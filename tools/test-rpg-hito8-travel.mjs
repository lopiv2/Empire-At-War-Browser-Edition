// HITO 8 slice 4 (Galaxy travel) - the landed ship carries the pilot.
//
// travel.js is pure: deterministic planet seeds, terrain->biome mapping and a
// travel save that preserves the pilot. world.js parks the exact ALO fighter
// picked at creation by the landing zone (placeholder hull until the model
// arrives) and opens the galaxy map on board.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const noCoreStatics = (name, src) => {
  const statics = [...src.matchAll(/^\s+import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(
    statics.every(s => !s.includes('game/') && s.startsWith('.')),
    `${name} stays decoupled: ` + statics.join(',')
  );
};
noCoreStatics('rpg-core/travel.js', read('js/rpg/rpg-core/travel.js'));

const travel = await mod('js/rpg/rpg-core/travel.js');
const persist = await mod('js/rpg/rpg-core/persist.js');

// --- deterministic planet mapping ---
{
  assert.equal(travel.planetSeed('Kuat'), travel.planetSeed('Kuat'), 'same planet => same seed');
  assert.ok(Number.isInteger(travel.planetSeed('Kuat')), 'seed is an integer');
  assert.notEqual(travel.planetSeed('Kuat'), travel.planetSeed('Hoth'), 'different planets differ');
  assert.equal(travel.biomeForTerrain('Snowy Plains'), 'snow', 'snow terrain maps cold');
  assert.equal(travel.biomeForTerrain('Desert Wastes'), 'arid', 'desert defaults warm');
  assert.equal(travel.biomeForTerrain('Unknown'), 'arid', 'unknown defaults warm');
  const w = travel.travelWorld({ id: 'TATOOINE', name: 'Tatooine', terrain: 'Desert' });
  assert.deepEqual(w, { id: 'TATOOINE', name: 'Tatooine', terrain: 'Desert', seed: travel.planetSeed('TATOOINE'), biome: 'arid' });
  assert.equal(travel.biomeForTerrain('Tundra Wastes'), 'snow', 'cold variants map to snow');
  assert.equal(travel.biomeForTerrain('Glacier Fields'), 'snow');
  assert.equal(travel.biomeForTerrain('Forest Moon'), 'forest', 'forest palettes resolve from real maps now');
  assert.equal(travel.biomeForTerrain('Endor Jungle'), 'forest');
  assert.equal(travel.biomeForTerrain('Naboo Grasslands'), 'grass');
  assert.equal(travel.biomeForTerrain('Mustafar Volcanic'), 'volcanic');
  assert.equal(travel.biomeForTerrain('Dagobah Swamp'), 'swamp');
  assert.equal(travel.biomeForTerrain('Coruscant Urban'), 'urban');
}

// --- travel keeps the pilot, resets the planet ---
{
  const pilot = {
    player: { name: 'Vex', level: 4, credits: 500 },
    inventory: { items: { RPG_ITEM_ORE: 6 } },
    reputations: { SETTLERS: 25 },
    properties: [{ id: 'deed-1', kind: 'ship', type: 'X-WING' }],
    flags: { faction: 'Rebel', profession: 'SCOUT', ship: 'X-WING' },
    missions: { done: [{ id: 'M-1', title: 'Old work' }] }
  };
  const s = travel.buildTravelState(pilot, 4321, 'snow');
  assert.equal(s.seed, 4321);
  assert.equal(s.biome, 'snow');
  assert.deepEqual(s.player, pilot.player, 'pilot carries over');
  assert.deepEqual(s.inventory, pilot.inventory, 'cargo carries over');
  assert.deepEqual(s.reputations, pilot.reputations, 'standing carries over');
  assert.deepEqual(s.properties, pilot.properties, 'ship deed carries over');
  assert.deepEqual(s.flags, pilot.flags, 'identity carries over');
  assert.deepEqual(s.missions, { active: [], done: pilot.missions.done }, 'history kept, no planet-bound contracts');
  assert.deepEqual(s.collected, [], 'planet loot resets');
  const bad = persist.validateRpgSave({ version: 1, ...s });
  assert.ok(bad.ok, 'travel output passes the real save validator');
  assert.throws(() => travel.buildTravelState(pilot, 1.5, 'snow'), 'seed must be an integer');
  assert.throws(() => travel.buildTravelState(pilot, 7, 'void'), 'biome must be known');
  assert.throws(() => travel.buildTravelState(null, 7, 'arid'), 'pilot required');
  for (const b of ['arid', 'snow', 'forest', 'grass', 'volcanic', 'swamp', 'urban'])
    assert.equal(travel.buildTravelState(pilot, 7, b).biome, b, `${b} travels`);
}

// --- world.js parks YOUR ALO fighter and wires the galaxy map ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['openTravel', 'closeTravel', 'doTravel', 'buildTravelState', 'rpgTravel', 'spawnShip', 'cast.ship'])
    assert.ok(src.includes(token), `world.js runs travel (${token})`);
  for (const token of ['loadShipModel', 'Squadron_Units', 'Space_Model_Name', 'SHIP_SIZE'])
    assert.ok(src.includes(token), `world.js parks the real ALO fighter (${token})`);
}

console.log('ok test-rpg-hito8-travel.mjs');
