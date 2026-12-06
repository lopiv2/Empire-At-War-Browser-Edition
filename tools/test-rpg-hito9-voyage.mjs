// HITO 9 - voyage rules: fuel/time/blockades/danger/encounters (pure).
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const voyage = await mod('js/rpg/rpg-core/voyage.js');
const { REL_WAR, REL_NEUTRAL } = await mod('js/rpg/galaxy-sim/model.js');

// --- fuel lives in the explore-save inventory; old saves still work ---
{
  const pilot = { player: { credits: 100 }, inventory: { items: {} } };
  assert.equal(voyage.fuelOf(pilot), 0);
  voyage.addFuel(pilot, 10);
  assert.equal(voyage.fuelOf(pilot), 10);
  assert.equal(voyage.spendFuel(pilot, 4), true);
  assert.equal(voyage.fuelOf(pilot), 6);
  assert.equal(voyage.spendFuel(pilot, 99), false, 'no partial spend');
  assert.equal(voyage.refuelCost(3), 3 * voyage.FUEL_PRICE);
}

// --- time comes from engine link costs, min 1 day per leg ---
{
  assert.equal(voyage.legDays({ cost: 10 }), 1);
  assert.equal(voyage.legDays({ cost: 60 }), 1);
  assert.equal(voyage.legDays({ cost: 61 }), 2);
  assert.equal(voyage.voyageFuel([{}, {}]), 2 * voyage.FUEL_PER_LEG);
  assert.equal(voyage.voyageDays([{ cost: 10 }, { cost: 130 }]), 1 + 3);
}

// --- planVoyage: honest blocks, never invented routes ---
{
  const galaxy = {
    planets: [0, 1, 2].map(i => ({ index: i, name: 'P' + i, type: { name: 'P' + i }, pos: [i * 10, 0, 0], background: false, selectable: true })),
    routes: [{ a: 0, b: 1, type: { name: 'R01' } }],
    links: [[{ to: 1, cost: 10 }], [{ to: 0, cost: 10 }], []]
  };
  const sim = { seed: 1, day: 0, planets: [{ id: 'P0', owner: 'Empire', fort: 0, fleet: 0 }, { id: 'P1', owner: 'Empire', fort: 0, fleet: 0 }], factions: [{ id: 'Empire' }], relations: {} };
  const rich = { inventory: { items: { [voyage.FUEL_ITEM]: 99 } } };
  const ok = voyage.planVoyage({ galaxy, sim, pilot: rich, faction: 'Empire', from: 0, to: 1, path: { path: [0, 1], legs: [{ a: 0, b: 1, cost: 10 }] } });
  assert.equal(ok.ok, true);
  assert.equal(ok.fuel, voyage.FUEL_PER_LEG);
  const poor = { inventory: { items: {} } };
  const noFuel = voyage.planVoyage({ galaxy, sim, pilot: poor, faction: 'Empire', from: 0, to: 1, path: { path: [0, 1], legs: [{ a: 0, b: 1, cost: 10 }] } });
  assert.equal(noFuel.ok, false, 'fuel blocks, honestly');
  const noPath = voyage.planVoyage({ galaxy, sim, pilot: rich, faction: 'Empire', from: 0, to: 2, path: { path: [], legs: [] } });
  assert.equal(noPath.ok, false, 'no invented shortcuts');
  assert.equal(voyage.planVoyage({ galaxy, sim, pilot: rich, faction: 'Empire', from: 1, to: 1, path: { path: [1], legs: [] } }).ok, false);
}

// --- blockades: fortified enemy worlds stop transit; danger only warns ---
{
  const galaxy = {
    planets: [0, 1, 2].map(i => ({ index: i, name: 'P' + i, type: { name: 'P' + i }, pos: [i * 10, 0, 0], background: false, selectable: true })),
    routes: [],
    links: [[{ to: 1, cost: 10 }], [{ to: 0, cost: 10 }, { to: 2, cost: 10 }], [{ to: 1, cost: 10 }]]
  };
  const sim = {
    seed: 1, day: 0,
    planets: [{ id: 'P0', owner: 'Empire', fort: 0, fleet: 0 }, { id: 'P1', owner: 'Rebel', fort: 9, fleet: 9 }, { id: 'P2', owner: 'Empire', fort: 0, fleet: 0 }],
    factions: [{ id: 'Empire' }, { id: 'Rebel' }],
    relations: { 'Empire|Rebel': REL_WAR, 'Rebel|Empire': REL_WAR }
  };
  const rich = { inventory: { items: { [voyage.FUEL_ITEM]: 99 } } };
  const blocked = voyage.planVoyage({ galaxy, sim, pilot: rich, faction: 'Empire', from: 0, to: 2, path: { path: [0, 1, 2], legs: [{ a: 0, b: 1, cost: 10 }, { a: 1, b: 2, cost: 10 }] } });
  assert.equal(blocked.ok, false, 'fortified enemy transit blocks');
  assert.match(blocked.reason, /bloqueo/);
  sim.planets[1].fort = 1;
  sim.planets[1].fleet = 0;
  const risky = voyage.planVoyage({ galaxy, sim, pilot: rich, faction: 'Empire', from: 0, to: 2, path: { path: [0, 1, 2], legs: [{ a: 0, b: 1, cost: 10 }, { a: 1, b: 2, cost: 10 }] } });
  assert.equal(risky.ok, true, 'weak enemy presence warns instead of blocking');
  assert.ok(risky.danger.length >= 1);
  void REL_NEUTRAL;
}

// --- events: deterministic, applied without navigation ---
{
  const mk = (seed, day, from, to, leg) => voyage.voyageRng(seed, day, from, to, leg);
  const a = voyage.rollLegEvent({ rand: mk(7, 3, 0, 1, 0) });
  const b = voyage.rollLegEvent({ rand: mk(7, 3, 0, 1, 0) });
  assert.deepEqual(a, b, 'same seed/day/leg => same event');
  const pilot = { player: { credits: 200, health: 100, maxHealth: 100, xp: 0 }, inventory: { items: { [voyage.FUEL_ITEM]: 10 } } };
  const r = voyage.applyLegEvent(pilot, { kind: 'intercept-bribe', credits: voyage.BRIBE_COST });
  assert.equal(r.applied, true);
  assert.equal(pilot.player.credits, 200 - voyage.BRIBE_COST);
  const broke = { player: { credits: 0, health: 100, maxHealth: 100 }, inventory: { items: {} } };
  const rb = voyage.applyLegEvent(broke, { kind: 'intercept-bribe', credits: voyage.BRIBE_COST });
  assert.equal(rb.aborted, true, 'no bribe money => fight + abort');
}

// no static game/ imports: voyage stays usable from rpg-core + Node
{
  const fs = await import('node:fs');
  const src = fs.readFileSync(path.join(pub, 'js/rpg/rpg-core/voyage.js'), 'utf8');
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/')), 'voyage never imports game/: ' + statics.join(','));
}

console.log('ok test-rpg-hito9-voyage.mjs');
