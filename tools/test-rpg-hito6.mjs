// HITO 6 - persistent galaxy sim: determinism, invariants, conquest, saves.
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

// Small synthetic map: two clusters so borders and conquests are forced.
const fixture = () => ({
  planets: [
    { id: 'A1', name: 'A One', credit: 80, x: 0, y: 0, terrain: 'Temperate', groundBase: 2, spaceBase: 2 },
    { id: 'A2', name: 'A Two', credit: 60, x: 10, y: 0, terrain: 'Desert', groundBase: 1, spaceBase: 1 },
    { id: 'B1', name: 'B One', credit: 70, x: 100, y: 0, terrain: 'Snow', groundBase: 2, spaceBase: 2 },
    { id: 'B2', name: 'B Two', credit: 60, x: 110, y: 0, terrain: 'Forest', groundBase: 1, spaceBase: 1 }
  ],
  factions: ['Empire', 'Rebel', 'Underworld']
});

const model = await mod('js/rpg/galaxy-sim/model.js');
const sim = await mod('js/rpg/galaxy-sim/sim.js');
for (const f of ['data.js', 'model.js', 'sim.js']) noCoreStatics(f, read('js/rpg/galaxy-sim/' + f));

// --- setup: contiguous blocks, valid owners, sane relations ---
{
  const g = model.createGalaxy(fixture(), 7);
  assert.equal(g.planets.length, 4);
  assert.ok(
    g.planets.every(p => ['Empire', 'Rebel', 'Underworld'].includes(p.owner)),
    'owners are real factions'
  );
  const owners = new Set(g.planets.map(p => p.owner));
  assert.ok(owners.size > 1, 'more than one faction holds ground');
  assert.equal(model.relationOf(g, 'Empire', 'Rebel'), 1, 'classic rivalry starts at war');
  assert.equal(model.relationOf(g, 'Empire', 'Underworld'), 2, 'others neutral');
  assert.equal(model.relationOf(g, 'Empire', 'Empire'), 0);
  assert.equal(g.wars['Empire|Rebel'], 0, 'initial wars are timestamped (peace clock runs)');
  for (const p of g.planets) assert.equal(g.links[p.id].length, 3, 'every planet links to 3 neighbours');
  // neighbours are the nearest by map distance (A1 links A2 first)
  assert.equal(g.links.A1[0], 'A2');
}

// --- determinism: same seed+steps => same history; 1xN == Nx1 ---
{
  const a = model.createGalaxy(fixture(), 99);
  const b = model.createGalaxy(fixture(), 99);
  sim.tickGalaxy(a, 25);
  for (let i = 0; i < 25; i++) sim.tickGalaxy(b, 1);
  assert.deepEqual(sim.summarizeGalaxy(a), sim.summarizeGalaxy(b), 'step shape does not change history');
  const c = model.createGalaxy(fixture(), 100);
  sim.tickGalaxy(c, 25);
  assert.ok(JSON.stringify(a) !== JSON.stringify(c), 'different seeds diverge');
}

// --- invariants hold after a long war ---
{
  const g = model.createGalaxy(fixture(), 5);
  sim.tickGalaxy(g, 120);
  const factions = new Set(g.factions.map(f => f.id));
  for (const p of g.planets) {
    assert.ok(factions.has(p.owner), 'no ownerless planets');
    assert.ok(p.fort >= 0 && p.fort <= 9, 'fort in range');
    assert.ok((p.fleet || 0) >= 0, 'no negative fleets');
  }
  for (const f of g.factions) assert.ok(f.credits >= 0, 'no negative treasuries');
  for (const f of g.fleets) {
    assert.ok(factions.has(f.owner), 'fleet owners valid');
    assert.ok(f.strength > 0 && f.eta >= 1, 'fleets sane');
  }
  for (const k of Object.keys(g.relations)) {
    const [x, y] = k.split('|');
    assert.equal(g.relations[k], g.relations[y + '|' + x], 'relations symmetric');
  }
}

// --- conquests happen, grant breathing room, stay deterministic ---
{
  const g = model.createGalaxy(fixture(), 3);
  sim.tickGalaxy(g, 200);
  const kinds = new Set(g.log.map(e => e.kind));
  assert.ok(kinds.has('conquest') || kinds.has('repulsed'), `battles resolve (saw: ${[...kinds]})`);
  const counts = {};
  for (const e of g.log) counts[e.kind] = (counts[e.kind] || 0) + 1;
  assert.ok((counts.peace || 0) >= 1, 'long wars can end in peace');
  assert.ok((counts.repulsed || 0) <= (counts.raid || 0) / 2, 'no daily suicide runs');
  const first = g.log.find(e => e.kind === 'conquest');
  if (first) {
    const again = g.log.find(e => e.kind === 'conquest' && e.planet === first.planet && e.day > first.day && e.day < first.day + 6);
    assert.ok(!again, 'fresh conquests get a breather');
  }
}

// --- persistence round-trips through generic slots ---
{
  const persist = await mod('js/rpg/rpg-core/persist.js');
  const backing = new Map();
  const store = {
    get: k => (backing.has(k) ? backing.get(k) : null),
    set: (k, v) => void backing.set(k, v),
    keys: () => [...backing.keys()]
  };
  const GALAXY_NS = 'swr-galaxy-test';
  const validate = s =>
    s && typeof s === 'object' && s.version === 1 && Array.isArray(s.planets) ? { ok: true } : { ok: false, reason: 'bad shape' };
  const g = model.createGalaxy(fixture(), 11);
  sim.tickGalaxy(g, 30);
  const snap = sim.summarizeGalaxy(g);
  assert.ok(persist.saveSlot(GALAXY_NS, 1, 'campaign', snap, validate, store).ok, 'galaxy saves');
  const back = persist.loadSlot(GALAXY_NS, 'campaign', validate, store);
  assert.ok(back.ok && back.state.day === 30, 'galaxy loads');
  assert.deepEqual(persist.listSlots(GALAXY_NS, store), ['campaign']);
  // restored sims keep ticking deterministically
  const r1 = sim.restoreGalaxy(back.state);
  const r2 = sim.restoreGalaxy(JSON.parse(JSON.stringify(back.state)));
  sim.tickGalaxy(r1, 5);
  sim.tickGalaxy(r2, 5);
  assert.deepEqual(sim.summarizeGalaxy(r1).planets, sim.summarizeGalaxy(r2).planets, 'restored sims stay in lockstep');
}

// --- rpg.html galaxy view wiring (static) ---
{
  const html = read('rpg.html');
  for (const token of ['galaxy-sim', 'tickGalaxy', 'loadGalaxyData', '?galaxy='])
    assert.ok(html.includes(token), `rpg.html hosts the galaxy view (${token})`);
}

console.log('ok test-rpg-hito6.mjs');
