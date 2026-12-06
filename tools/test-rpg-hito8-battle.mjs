// HITO 8 slice 2 - bounty contracts with REAL battles.
//
// KELL offers bounties (level 3+): muster at the hideout, then Deploy launches
// a real play.html land battle. The battle reports its outcome through
// localStorage (see main.js gameOver hook); explore consumes the outcome on
// return: victory completes the contract with market relief, defeat keeps the
// contract active for a retry. ESCORT still needs inter-planet travel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const noCoreStatics = (name, src) => {
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(
    statics.every(s => !s.includes('game/') && s.startsWith('.')),
    `${name} stays decoupled: ` + statics.join(',')
  );
};
for (const f of ['templates.js', 'gen.js', 'tracker.js', 'battle-link.js']) noCoreStatics(f, read('js/rpg/missions/' + f));

const { TEMPLATES, blockedBy } = await mod('js/rpg/missions/templates.js');
const gen = await mod('js/rpg/missions/gen.js');
const tracker = await mod('js/rpg/missions/tracker.js');
const link = await mod('js/rpg/missions/battle-link.js');
const player = await mod('js/rpg/rpg-core/player.js');
const inv = await mod('js/rpg/rpg-core/inventory.js');
const rep = await mod('js/rpg/rpg-core/reputation.js');
const simEco = await mod('js/rpg/economy/simulation.js');
const { clearRpgTypes } = await mod('js/rpg/registry.js');
clearRpgTypes();
(await mod('js/rpg/economy/goods.js')).registerEconomyGoods();

const memStore = () => {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: k => void m.delete(k),
    keys: () => [...m.keys()]
  };
};

const ctxFor = (over = {}) => ({
  seed: 7,
  day: 10,
  side: 1920,
  giver: 'KELL',
  level: 3,
  repScore: () => 10,
  atWar: false,
  ...over
});

// --- battle-link: URL build, param parse, outcome records ---
{
  const mission = { id: 'M-7-10-BOUNTY_HUNT', objective: { type: 'bounty', mode: 'land', map: 'TATOOINE', faction: 'Rebel', enemy: 'Empire' } };
  const url = link.buildBattleUrl(mission, 'rpg.html?planet=7&biome=arid&n=96');
  assert.ok(url.startsWith('play.html?'), 'deploys to the battle page');
  assert.ok(url.includes('rpgMission=M-7-10-BOUNTY_HUNT'), 'carries the mission id');
  assert.ok(url.includes('mode=land'), 'bounty is a land battle');
  const parsed = link.parseBattleParams(url.slice(url.indexOf('?')));
  assert.deepEqual(parsed, { missionId: 'M-7-10-BOUNTY_HUNT', returnUrl: 'rpg.html?planet=7&biome=arid&n=96' });
  assert.equal(link.parseBattleParams('?mode=land'), null, 'no rpg params => null');
  assert.equal(link.parseBattleParams('?rpgMission=bogus&rpgReturn=rpg.html?planet=1'), null, 'bad id rejected');
  assert.equal(link.parseBattleParams('?rpgMission=M-1-2-X&rpgReturn=https://evil.example/'), null, 'off-app return rejected');

  const store = memStore();
  assert.equal(link.readOutcome(store, 'M-7-10-BOUNTY_HUNT'), null, 'no outcome yet');
  assert.ok(link.writeOutcome(store, 'M-7-10-BOUNTY_HUNT', true), 'victory recorded');
  assert.deepEqual(link.readOutcome(store, 'M-7-10-BOUNTY_HUNT').won, true);
  const consumed = link.consumeOutcome(store, 'M-7-10-BOUNTY_HUNT');
  assert.equal(consumed.won, true, 'one-shot read');
  assert.equal(link.readOutcome(store, 'M-7-10-BOUNTY_HUNT'), null, 'consumed');
  assert.equal(link.writeOutcome(store, 'bogus', true), false, 'bad id not stored');
}

// --- bounty offers: level-gated, on the map, with battle params ---
{
  const rookie = gen.generateOffers(ctxFor({ level: 2 }), 6);
  assert.ok(
    rookie.every(m => m.kind !== 'bounty'),
    'level 2 is not offered bounty work'
  );
  const hunter = gen.generateOffers(ctxFor({ level: 3 }), 8);
  const bounties = hunter.filter(m => m.kind === 'bounty');
  assert.ok(bounties.length >= 1, 'level 3 hunters get bounties');
  for (const m of bounties) {
    assert.equal(m.objective.type, 'bounty');
    assert.ok(m.objective.spots.length >= 1, 'bounty has a muster waypoint');
    for (const s of m.objective.spots) assert.ok(s.x >= 0 && s.x <= 1920 && s.y >= 0 && s.y <= 1920, 'muster on the map');
    assert.equal(m.objective.mode, 'land', 'bounty resolves in a land battle');
    assert.equal(link.outcomeKey(m.id), `swr-rpg-battle:${m.id}`, 'outcome key matches mission id');
  }
}

// --- bounty tracking: muster marks done but NEVER auto-completes; battleWon gates turn-in ---
{
  const board = tracker.createBoard();
  const offer = gen.generateOffers(ctxFor(), 8).find(m => m.kind === 'bounty');
  assert.ok(offer, 'bounty offer exists for the test board');
  tracker.acceptOffered(board, offer);
  const active = board.active.find(m => m.id === offer.id);
  const muster = offer.objective.spots[0];
  assert.deepEqual(tracker.noteVisit(board, muster.x, muster.y), [], 'muster alone never completes a bounty');
  assert.ok(muster.done, 'muster waypoint marked');
  assert.ok(!tracker.readyToTurnIn(active, () => 0), 'no battle yet: not ready');
  active.objective.battleWon = true;
  assert.ok(tracker.readyToTurnIn(active, () => 0), 'battle won: ready to resolve');
}

// --- full loop: accept -> muster -> victory outcome -> reward + market relief, defeat -> retry ---
{
  const board = tracker.createBoard();
  const p = player.createPlayer({ credits: 50 });
  const bag = inv.createInventory();
  const reps = rep.createReputations();
  const sim = simEco.createSim(7);
  const post = sim.stations.find(s => s.id === 'post');
  const beforeRation = post.market.stocks['RPG_ITEM_RATION'] || 0;
  const store = memStore();

  const offer = gen.generateOffers(ctxFor(), 8).find(m => m.kind === 'bounty');
  tracker.acceptOffered(board, offer);
  const active = board.active.find(m => m.id === offer.id);
  const muster = offer.objective.spots[0];
  tracker.noteVisit(board, muster.x, muster.y);

  // defeat: record consumed, contract stays active for a retry
  link.writeOutcome(store, offer.id, false);
  const lost = link.consumeOutcome(store, offer.id);
  assert.equal(lost.won, false);
  assert.ok(board.active.some(m => m.id === offer.id), 'defeat keeps the bounty active');

  // victory: reward + relief + completion, like world.js checkBattleOutcomes
  link.writeOutcome(store, offer.id, true);
  const won = link.consumeOutcome(store, offer.id);
  assert.equal(won.won, true);
  active.objective.battleWon = true;
  assert.ok(tracker.readyToTurnIn(active, t => inv.count(bag, t)), 'victory resolves');
  const r = tracker.grantReward(active, p, player, reps, rep);
  tracker.completeMission(board, active);
  const relief = simEco.clearRaiders(sim);
  assert.equal(r.credits, offer.reward.credits);
  assert.equal(post.market.stocks['RPG_ITEM_RATION'], beforeRation + relief.ration, 'victory relieves the Post');
  assert.equal(board.active.length, 0);
  assert.equal(board.done.length, 1);
  clearRpgTypes();
}

// --- world.js + main.js run the loop (static checks) ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['buildBattleUrl', 'deployToBattle', 'checkBattleOutcomes', 'readOutcome', 'consumeOutcome', 'swr-rpg-battle:'])
    assert.ok(src.includes(token), `world.js runs the battle loop (${token})`);
  const main = read('js/main.js');
  assert.ok(main.includes('rpgMission') && main.includes('swr-rpg-battle:'), 'battle reports back to explore');
  assert.ok(main.includes('Return to contracts'), 'battle offers a return link');
}

// --- template gates: bounty open, escort still locked ---
{
  assert.equal(blockedBy(TEMPLATES.find(t => t.id === 'BOUNTY_HUNT')), null, 'bounty is playable in HITO 8 slice 2');
  assert.ok(blockedBy(TEMPLATES.find(t => t.id === 'ESCORT')), 'escort still needs travel');
}

console.log('ok test-rpg-hito8-battle.mjs');
