// FASE 2/3 (Galaxy mode) - character creation, pure and Node-testable.
//
// validateCreation() checks the three choices against the centralized
// catalog (public/js/rpg/factions.js); buildRpgStart() assembles the
// explore-save payload (same shape world.js persistNow writes, minus the
// economy sim which explore creates fresh on first save). No DOM, no game
// imports: the menu overlay (galaxy-create.js) only renders + navigates.
import { createPlayer } from './player.js';
import { applyProfession, professionOf } from './professions.js';
import { createDeeds, grant } from './properties.js';
import { factionIds, resolveFactionId, getFaction, FACTION_CATALOG_VERSION } from '../factions.js';

// Central catalog (15). Legacy `Settlers` resolves to `Independent`.
export const CREATION_FACTIONS = factionIds();
export { FACTION_CATALOG_VERSION };

// Phase A: every pilot starts on the known-good demo world; faction changes
// tint, standing and ship, not the starting planet (travel comes later).
export const START_WORLD = { seed: 7, biome: 'arid' };

// Independent colonists start as one of their own: the Post trusts them.
// Legacy saves with `Settlers` keep working via the catalog alias.
// El catálogo ya aporta SETTLERS:25 vía Independent.relations.reputation,
// aquí solo se suma la reputación propia INDEPENDENT.
export const FACTION_REP = {
  Independent: { INDEPENDENT: 25 }
};

export function validateCreation({ name, faction, profession, ship }) {
  if (typeof name !== 'string' || !name.trim()) return { ok: false, reason: 'pilot needs a name' };
  if (!resolveFactionId(faction)) return { ok: false, reason: `unknown faction ${JSON.stringify(faction)}` };
  if (!professionOf(profession)) return { ok: false, reason: 'unknown profession' };
  if (typeof ship !== 'string' || !ship.trim()) return { ok: false, reason: 'pick a starter fighter' };
  return { ok: true };
}

/** Full explore-save state for a new pilot (ships as deeds, identity in flags). */
export function buildRpgStart({ name, faction, profession, ship }) {
  const bad = validateCreation({ name, faction, profession, ship });
  if (!bad.ok) throw new Error(bad.reason);
  const canonical = resolveFactionId(faction);
  const def = getFaction(canonical);
  const player = createPlayer({ name: name.trim() });
  const reputations = {};
  for (const [f, d] of Object.entries(FACTION_REP[canonical] || {})) reputations[f] = (reputations[f] || 0) + d;
  for (const [f, d] of Object.entries(def?.relations?.reputation || {})) reputations[f] = (reputations[f] || 0) + d;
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
    flags: { faction: canonical, factionCatalogVersion: FACTION_CATALOG_VERSION, profession: professionOf(profession).id, ship: ship.trim() },
    missions: { active: [], done: [] }
  };
}
