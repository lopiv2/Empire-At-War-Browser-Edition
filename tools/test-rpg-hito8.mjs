// HITO 8 slice 1 - assault contracts: playable on foot with real market relief.
//
// ASSAULT is the first combat contract: KELL offers a raider camp (level 2+),
// the player storms it on foot (visit-style waypoint), and clearing it restocks
// Sora's Post through clearRaiders (economy sim) + pays credits/rep/XP.
// ESCORT (travel) and BOUNTY_HUNT (real battles) stay locked for later slices.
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
for (const f of ['templates.js', 'gen.js', 'tracker.js']) noCoreStatics(f, read('js/rpg/missions/' + f));
noCoreStatics('economy/simulation.js', read('js/rpg/economy/simulation.js'));

const { TEMPLATES, blockedBy } = await mod('js/rpg/missions/templates.js');
const gen = await mod('js/rpg/missions/gen.js');
const tracker = await mod('js/rpg/missions/tracker.js');
const player = await mod('js/rpg/rpg-core/player.js');
const inv = await mod('js/rpg/rpg-core/inventory.js');
const rep = await mod('js/rpg/rpg-core/reputation.js');
const simEco = await import(new URL('file:///' + path.join(pub, 'js/rpg/economy/simulation.js').replaceAll('\\', '/')).href);
const { clearRpgTypes } = await mod('js/rpg/registry.js');
clearRpgTypes();
(await mod('js/rpg/economy/goods.js')).registerEconomyGoods();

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

// --- assault offers read live state, stay on the map ---
{
  const rookie = gen.generateOffers(ctxFor({ level: 1 }), 5);
  assert.ok(
    rookie.every(m => m.kind !== 'assault'),
    'rookie is not offered assault work'
  );
  const vet = gen.generateOffers(ctxFor({ level: 3 }), 6);
  const assaults = vet.filter(m => m.kind === 'assault');
  assert.ok(assaults.length >= 1, 'veterans get assault contracts');
  for (const m of assaults) {
    assert.equal(m.giver, 'KELL');
    assert.equal(m.objective.type, 'assault');
    assert.ok(m.objective.spots.length >= 1, 'assault has a camp waypoint');
    for (const s of m.objective.spots) assert.ok(s.x >= 0 && s.x <= 1920 && s.y >= 0 && s.y <= 1920, 'camp on the map');
    assert.ok(m.reward.credits > 0 && m.reward.xp > 0, 'assault pays');
  }
  // deterministic per (seed, day, giver) like every other offer
  const a = gen.generateOffers(ctxFor(), 3);
  const b = gen.generateOffers(ctxFor(), 3);
  assert.deepEqual(a, b, 'same universe+day => same board');
}

// --- assault tracking: waypoint marks the camp done, then it is turn-ready ---
{
  const board = tracker.createBoard();
  const p = player.createPlayer({ credits: 50 });
  const bag = inv.createInventory();
  const reps = rep.createReputations();
  const offer = gen.generateOffers(ctxFor(), 5).find(m => m.kind === 'assault');
  assert.ok(offer, 'assault offer exists for the test board');
  tracker.acceptOffered(board, offer);
  const camp = offer.objective.spots[0];
  assert.deepEqual(tracker.noteVisit(board, camp.x + 500, camp.y + 500), [], 'far away: camp untouched');
  assert.ok(!tracker.readyToTurnIn(offer, t => inv.count(bag, t)), 'camp standing: not ready');
  const done = tracker.noteVisit(board, camp.x + 5, camp.y - 5);
  assert.equal(done.length, 1, 'camp stormed');
  assert.ok(tracker.readyToTurnIn(done[0], t => inv.count(bag, t)), 'cleared camp needs no turn-in goods');
  const r = tracker.grantReward(done[0], p, player, reps, rep);
  tracker.completeMission(board, done[0]);
  assert.equal(r.credits, offer.reward.credits);
  assert.equal(board.active.length, 0);
  assert.equal(board.done.length, 1);
  clearRpgTypes();
}

// --- clearing raiders relieves the Post and persists through save roundtrip ---
{
  const sim = simEco.createSim(7);
  const post = sim.stations.find(s => s.id === 'post');
  const beforeRation = post.market.stocks['RPG_ITEM_RATION'] || 0;
  const beforeOre = post.market.stocks['RPG_ITEM_ORE'] || 0;
  const relief = simEco.clearRaiders(sim);
  assert.deepEqual(relief, { ration: 4, ore: 2 });
  assert.equal(post.market.stocks['RPG_ITEM_RATION'], beforeRation + 4, 'post restocked rations');
  assert.equal(post.market.stocks['RPG_ITEM_ORE'], beforeOre + 2, 'post restocked ore');
  assert.ok(sim.log.some(e => e.kind === 'raid-cleared'), 'relief is logged');
  const snap = simEco.summarizeSim(sim);
  const back = simEco.restoreSim(snap);
  const postBack = back.stations.find(s => s.id === 'post');
  assert.equal(postBack.market.stocks['RPG_ITEM_RATION'], beforeRation + 4, 'relief survives save roundtrip');
  assert.ok(back.log.some(e => e.kind === 'raid-cleared'), 'log survives save roundtrip');
}

// --- world.js hooks the assault flow (static: browser-only scene code) ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['clearRaiders', 'assault', 'spawnPoiMarks', 'refreshMissionsUI'])
    assert.ok(src.includes(token), `world.js runs the assault flow (${token})`);
  assert.ok(!src.includes('expireMissions'), 'world.js no longer expires contracts');
}

// --- assault template is unlocked (slice 1), bounty unlocked via real battles (slice 2), escort stays locked ---
{
  const assault = TEMPLATES.find(t => t.id === 'ASSAULT');
  assert.equal(blockedBy(assault), null, 'assault is playable in HITO 8 slice 1');
  const bounty = TEMPLATES.find(t => t.id === 'BOUNTY_HUNT');
  assert.equal(blockedBy(bounty), null, 'bounty is playable in HITO 8 slice 2');
  const escort = TEMPLATES.find(t => t.id === 'ESCORT');
  assert.ok(blockedBy(escort), 'escort still needs travel');
}

console.log('ok test-rpg-hito8.mjs');
