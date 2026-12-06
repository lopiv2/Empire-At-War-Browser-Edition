// HITO 7 - procedural missions: coherent offers, tracking, rewards.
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

const { TEMPLATES, blockedBy } = await mod('js/rpg/missions/templates.js');
const gen = await mod('js/rpg/missions/gen.js');
const tracker = await mod('js/rpg/missions/tracker.js');
const player = await mod('js/rpg/rpg-core/player.js');
const inv = await mod('js/rpg/rpg-core/inventory.js');
const rep = await mod('js/rpg/rpg-core/reputation.js');
const { clearRpgTypes } = await mod('js/rpg/registry.js');
clearRpgTypes();
(await mod('js/rpg/economy/goods.js')).registerEconomyGoods();

const ctxFor = (over = {}) => ({
  seed: 7,
  day: 10,
  side: 1920,
  giver: 'SORA',
  level: 1,
  repScore: () => 0,
  atWar: false,
  ...over
});

// --- offers are deterministic per (seed, day, giver) ---
{
  const a = gen.generateOffers(ctxFor(), 3);
  const b = gen.generateOffers(ctxFor(), 3);
  assert.deepEqual(a, b, 'same universe+day => same board');
  assert.deepEqual(gen.generateOffers(ctxFor({ day: 11 }), 3) === a, false, 'board refreshes daily');
  const c = gen.generateOffers({ ...ctxFor(), giver: 'KELL' }, 3);
  assert.ok(
    c.every(m => m.giver === 'KELL'),
    'giver-specific boards'
  );
  // POIs stay on the map
  for (const m of [...a, ...c]) {
    const spots = m.objective.type === 'visit' ? m.objective.spots : m.objective.x !== undefined ? [m.objective] : [];
    for (const s of spots) assert.ok(s.x >= 0 && s.x <= 1920 && s.y >= 0 && s.y <= 1920, 'POI in bounds');
  }
}

// --- coherence: gates read live state ---
{
  // level 1 rookie: no PATROL (needs 2), no COURIER (needs 2), no ASSAULT (needs 2)
  const rookie = gen.generateOffers({ ...ctxFor(), giver: 'KELL' }, 5);
  assert.ok(
    rookie.every(m => m.kind !== 'visit' && m.kind !== 'courier' && m.kind !== 'assault'),
    'rookie is not offered veteran work'
  );
  const vet = gen.generateOffers({ ...ctxFor(), giver: 'KELL', level: 3 }, 5);
  assert.ok(
    vet.some(m => m.kind === 'visit'),
    'veterans get patrols'
  );
  // war effort only while at war
  const peace = gen.generateOffers({ ...ctxFor(), giver: 'KELL', level: 5, atWar: false }, 6);
  assert.ok(
    peace.every(m => m.kind !== 'deliver' || m.title.indexOf('War effort') !== 0),
    'no war work in peacetime'
  );
  const war = gen.generateOffers({ ...ctxFor(), giver: 'KELL', level: 5, atWar: true }, 6);
  assert.ok(
    war.some(m => m.title.indexOf('War effort') === 0),
    'wars create war work'
  );
  // cold standing blocks scrap runs (needs >= 0)
  const cold = gen.generateOffers({ ...ctxFor(), repScore: () => -10 }, 5);
  assert.ok(
    cold.every(m => !(m.objective.item === 'RPG_ITEM_SCRAP')),
    'cold standing blocks scrap runs'
  );
  // locked kinds never ship as playable offers
  const all = [...gen.generateOffers(ctxFor({ level: 9 }), 6), ...gen.generateOffers({ ...ctxFor({ level: 9 }), giver: 'KELL' }, 6)];
  assert.ok(
    all.every(m => m.status === 'offered' && !m.locked),
    'no locked mission is playable'
  );
  // HITO 8 slice 2: ASSAULT + BOUNTY are playable now; only ESCORT (SORA) stays locked
  const lockedKell = gen.lockedOffers('KELL');
  assert.ok(
    lockedKell.every(m => m.status === 'locked' && m.locked),
    'locked kinds disclosed honestly'
  );
  assert.ok(
    lockedKell.length === 0,
    'KELL has no locked contracts left (assault + bounty playable)'
  );
  const lockedSora = gen.lockedOffers('SORA');
  assert.ok(
    lockedSora.length >= 1 && lockedSora.some(m => m.kind === 'escort'),
    'escort still needs travel'
  );
  assert.ok(
    TEMPLATES.every(t => blockedBy(t) === null || t.giver),
    'locked() is total'
  );
}

// --- tracking: accept, progress, complete, reward, abandon, expire ---
{
  const board = tracker.createBoard();
  const p = player.createPlayer({ credits: 50 });
  const bag = inv.createInventory();
  const reps = rep.createReputations();

  // PATROL completes by walking the waypoints
  const patrol = {
    id: 'M-1',
    kind: 'visit',
    giver: 'KELL',
    title: 'P',
    text: '',
    objective: { type: 'visit', spots: [{ x: 0, y: 0, label: 'A', done: false }] },
    reward: { credits: 40, rep: { SETTLERS: 2 }, xp: 10 },
    expiresDay: 99,
    status: 'offered'
  };
  tracker.acceptOffered(board, patrol);
  assert.deepEqual(tracker.noteVisit(board, 500, 500), [], 'far away: nothing');
  const done1 = tracker.noteVisit(board, 10, 10);
  assert.equal(done1.length, 1, 'waypoint reached');
  const r1 = tracker.grantReward(done1[0], p, player, reps, rep);
  tracker.completeMission(board, done1[0]);
  assert.equal(r1.credits, 40);
  assert.equal(p.credits, 90);
  assert.equal(rep.scoreOf(reps, 'SETTLERS'), 2);
  assert.equal(board.active.length, 0);
  assert.equal(board.done.length, 1);

  // PROFIT completes by trading
  const profit = {
    id: 'M-2',
    kind: 'profit',
    giver: 'SORA',
    title: 'P',
    text: '',
    objective: { type: 'profit', amount: 100, earned: 0 },
    reward: { credits: 10, rep: {}, xp: 5 },
    expiresDay: 99,
    status: 'offered'
  };
  tracker.acceptOffered(board, profit);
  assert.deepEqual(tracker.noteTrade(board, 60), []);
  assert.equal(tracker.noteTrade(board, 50).length, 1, 'profit target hit');

  // DELIVER readiness reads the real bag
  inv.add(bag, 'RPG_ITEM_ORE', 3);
  const del = {
    id: 'M-3',
    kind: 'deliver',
    giver: 'SORA',
    title: 'D',
    text: '',
    objective: { type: 'deliver', item: 'RPG_ITEM_ORE', qty: 3, to: 'SORA' },
    reward: { credits: 0, rep: {}, xp: 0 },
    expiresDay: 99,
    status: 'active'
  };
  assert.ok(
    tracker.readyToTurnIn(del, t => inv.count(bag, t)),
    'bag satisfies delivery'
  );

  // COURIER: pickup flags the cache, turn-in happens at the NPC (no auto-complete)
  tracker.acceptOffered(board, {
    id: 'M-C',
    kind: 'courier',
    giver: 'KELL',
    title: 'C',
    text: '',
    objective: { type: 'courier', item: 'RPG_ITEM_RATION', qty: 1, x: 10, y: 10, label: 'cache', to: 'KELL' },
    reward: { credits: 5, rep: {}, xp: 1 },
    expiresDay: 99,
    status: 'offered'
  });
  assert.deepEqual(tracker.noteVisit(board, 10, 10), [], 'courier pickup does not auto-complete');
  assert.deepEqual(tracker.noteCourier(board, 100, 100), [], 'too far: nothing grabbed');
  const grabbed = tracker.noteCourier(board, 10, 10);
  assert.equal(grabbed.length, 1, 'cache secured near the marker');
  assert.ok(
    tracker.readyToTurnIn(grabbed[0], () => 0),
    'turn-in ready without needing goods'
  );
  assert.deepEqual(tracker.noteCourier(board, 10, 10), [], 'no double grab');

  // abandon + sin caducidad (los contratos aceptados nunca expiran)
  tracker.acceptOffered(board, { ...del, id: 'M-4' });
  assert.ok(tracker.abandon(board, 'M-4'));
  assert.ok(!tracker.abandon(board, 'M-4'), 'double abandon fails');
  tracker.acceptOffered(board, { ...del, id: 'M-5', expiresDay: 12 });
  const expired = tracker.expireMissions(board, 13);
  assert.equal(expired.length, 0, 'los contratos no caducan');
  assert.ok(
    board.active.some(m => m.id === 'M-5'),
    'la misión sigue activa después del día límite antiguo'
  );
  clearRpgTypes();
}

// --- world.js hooks the board (static: browser-only scene code) ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of [
    'generateOffers',
    'lockedOffers',
    'acceptOffered',
    'spawnPoiMarks',
    'noteCourier',
    'completeContract',
    'renderContracts',
    'makePoiMarker'
  ])
    assert.ok(src.includes(token), `world.js runs the mission board (${token})`);
}

console.log('ok test-rpg-hito7.mjs');
