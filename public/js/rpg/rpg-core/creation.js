// HITO 8 slice 3 (Galaxy mode) - character creation, pure and Node-testable.
//
// validateCreation() checks the three choices; buildRpgStart() assembles the
// explore-save payload (same shape world.js persistNow writes, minus the
// economy sim which explore creates fresh on first save). No DOM, no game
// imports: the menu overlay (galaxy-create.js) only renders + navigates.
import { createPlayer } from './player.js';
import { applyProfession, professionOf } from './professions.js';
import { createDeeds, grant } from './properties.js';

export const CREATION_FACTIONS = ['Empire', 'Rebel', 'Underworld', 'Settlers'];

// Phase A: every pilot starts on the known-good demo world; faction changes
// tint, standing and ship, not the starting planet (travel comes later).
export const START_WORLD = { seed: 7, biome: 'arid' };

// Independent colonists start as one of their own: the Post trusts them.
export const FACTION_REP = { Settlers: { SETTLERS: 25 } };

export function validateCreation({ name, faction, profession, ship }) {
  if (typeof name !== 'string' || !name.trim()) return { ok: false, reason: 'pilot needs a name' };
  if (!CREATION_FACTIONS.includes(faction)) return { ok: false, reason: `faction must be one of ${CREATION_FACTIONS.join(', ')}` };
  if (!professionOf(profession)) return { ok: false, reason: 'unknown profession' };
  if (typeof ship !== 'string' || !ship.trim()) return { ok: false, reason: 'pick a starter fighter' };
  return { ok: true };
}

/** Full explore-save state for a new pilot (ships as deeds, identity in flags). */
export function buildRpgStart({ name, faction, profession, ship }) {
  const bad = validateCreation({ name, faction, profession, ship });
  if (!bad.ok) throw new Error(bad.reason);
  const player = createPlayer({ name: name.trim() });
  const reputations = {};
  for (const [f, d] of Object.entries(FACTION_REP[faction] || {})) reputations[f] = (reputations[f] || 0) + d;
  applyProfession(player, profession, reputations);
  const deeds = createDeeds();
  grant(deeds, { kind: 'ship', type: ship.trim(), where: 'Sora\u2019s Post hangar' });
  return {
    seed: START_WORLD.seed,
    biome: START_WORLD.biome,
    player: { ...player },
    inventory: { items: {} },
    reputations,
    properties: deeds.map(d => ({ ...d })),
    collected: [],
    flags: { faction, profession: professionOf(profession).id, ship: ship.trim() },
    missions: { active: [], done: [] }
  };
}
