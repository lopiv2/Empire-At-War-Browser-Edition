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

// Only two palettes are dumped from real maps so far (Tatooine -> arid,
// Hoth -> snow): cold terrains resolve to snow, everything else falls back
// to arid until forest/volcanic/... palettes are dumped from the game
// (see tools/dump-terrain-reference.mjs). The fallback is documented, not
// silent: travelWorld keeps the real terrain string for the UI.
export function biomeForTerrain(terrain) {
  return /snow|ice|hoth|frost|tundra|glacier|arctic|polar|frozen/i.test(String(terrain || '')) ? 'snow' : 'arid';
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
  if (biome !== 'arid' && biome !== 'snow') throw new Error('travel needs a known biome');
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
