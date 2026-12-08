// HITO 8 slice 4 (Galaxy travel) - planet hopping, pure and Node-testable.
//
// The landed ship carries the pilot between worlds: buildTravelState() keeps
// the pilot (player, inventory, standing, deeds, identity flags) and starts a
// fresh planet (empty missions/planet loot, fresh economy sim built by explore
// on arrival). Done contracts are history and travel with the pilot.
// Travel is blocked while contracts are active (world.js enforces it): their
// waypoints belong to the planet being left behind.
export function planetSeed(id) {
  let h = 2166136261;
  for (const ch of String(id)) {
    h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  }
  return (h % 90000) + 1000;
}

// Landed biomes and their dumped-or-resolved palettes: arid (Tatooine) and
// snow (Hoth) ship baked layer dumps; forest/grass/volcanic/swamp/urban
// resolve layers, water, clouds, sky and props at runtime from a real land
// map of that terrain (planet Land_Tactical_Map -> loadMap, see biomeref.js).
// The fallback is documented, not silent: travelWorld keeps the real terrain
// string for the UI.
const ORDER = ['snow', 'forest', 'grass', 'volcanic', 'swamp', 'urban', 'arid'];
const RX = {
  snow: /snow|ice|hoth|frost|tundra|glacier|arctic|polar|frozen/i,
  forest: /forest|jungle|rainforest|wooded|kashyyyk|yavin/i,
  grass: /grass|plains|savanna|steppe|meadow|prairie|pasture/i,
  volcanic: /volcan|lava|mustafar/i,
  swamp: /swamp|marsh|bog|dagobah|fen/i,
  urban: /urban|city|coruscant|metropol/i,
  arid: /desert|arid|barren|canyon|dune|wastes/i
};
export function biomeForTerrain(terrain) {
  const s = String(terrain || '');
  for (const b of ORDER) if (RX[b].test(s)) return b;
  return 'arid';
}

export const travelWorld = ({ id, name, terrain }) => ({
  id,
  name: String(name || id).replace(/_/g, ' '),
  terrain: String(terrain || 'Unknown'),
  seed: planetSeed(id),
  biome: biomeForTerrain(terrain)
});

/**
 * Fresh explore-save for the destination planet, preserving the pilot.
 * pilot = { player, inventory, reputations, properties, flags } (save shape).
 */
export function buildTravelState(pilot, seed, biome) {
  if (!pilot || typeof pilot !== 'object') throw new Error('travel needs the pilot state');
  if (!Number.isInteger(seed)) throw new Error('travel needs an integer seed');
  if (!['arid', 'snow', 'forest', 'grass', 'volcanic', 'swamp', 'urban'].includes(biome)) throw new Error('travel needs a known biome');
  return {
    seed,
    biome,
    player: { ...(pilot.player || {}) },
    inventory: { items: { ...((pilot.inventory && pilot.inventory.items) || {}) } },
    reputations: { ...(pilot.reputations || {}) },
    properties: (pilot.properties || []).map(d => ({ ...d })),
    collected: [],
    flags: { ...(pilot.flags || {}) },
    missions: { active: [], done: [...((pilot.missions && pilot.missions.done) || [])] }
  };
}
