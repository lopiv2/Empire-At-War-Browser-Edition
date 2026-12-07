// FASE 4 — Integración RPG: jugador ↔ facción ↔ reputación ↔ sim galáctica.
//
// Puente entre el piloto (explore-save), el catálogo (factions.js) y la
// sim (galaxy-sim/model.js + sim.js). Puro y testeable en Node: sin game/*,
// sin DOM. La sim importa esto solo para datos iniciales; el mapa
// (galaxy-map.js) lo usa para registrar al jugador y migrar saves viejos.
import { resolveFactionId, getFaction, factionIds, FACTION_CATALOG_VERSION } from './factions.js';

export const FACTION_INTEGRATION_VERSION = 1;

/** Facción canónica del piloto. Legacy `Settlers` → `Independent`. */
export function getPlayerFactionId(pilot) {
  const raw = pilot?.flags?.faction || pilot?.faction || null;
  return resolveFactionId(raw);
}

/** true si la sim contiene a la facción del jugador. */
export function simHasPlayerFaction(sim, pilot) {
  const id = getPlayerFactionId(pilot);
  if (!id) return false;
  return (sim?.factions || []).some(f => String(f.id).toUpperCase() === id.toUpperCase());
}

/** Reputación inicial al crear: catálogo + alias legacy (misma regla que creation.js). */
export function startingReputations(factionId) {
  const canonical = resolveFactionId(factionId);
  if (!canonical) return {};
  const out = {};
  const def = getFaction(canonical);
  if (canonical === 'Independent') out.INDEPENDENT = (out.INDEPENDENT || 0) + 25;
  for (const [f, d] of Object.entries(def?.relations?.reputation || {})) out[f] = (out[f] || 0) + d;
  if (canonical === 'Independent') out.SETTLERS = (out.SETTLERS || 0) + 25;
  return out;
}

/** Relaciones iniciales entre un conjunto de facciones según el catálogo. */
export function initialRelationsFor(ids) {
  const up = ids.map(s => String(s));
  const wars = [];
  const allies = [];
  for (const id of up) {
    const def = getFaction(id);
    if (!def) continue;
    for (const e of def.relations?.enemies || []) {
      if (up.some(x => x.toUpperCase() === String(e).toUpperCase())) wars.push([id, e]);
    }
    for (const a of def.relations?.allies || []) {
      if (up.some(x => x.toUpperCase() === String(a).toUpperCase())) allies.push([id, a]);
    }
  }
  return { wars, allies };
}

/** Presencia de una facción en la sim: planetas, flotas, bases e influencia. */
export function factionPresence(sim, factionId) {
  const up = String(factionId).toUpperCase();
  const planets = (sim?.planets || []).filter(p => String(p.owner).toUpperCase() === up);
  const fleets = (sim?.fleets || []).filter(f => String(f.owner).toUpperCase() === up);
  const bases = (sim?.bases || []).filter(b => String(b.owner).toUpperCase() === up);
  const influence = sim?.influence?.[factionId] ?? sim?.influence?.[up] ?? null;
  const points = influence && typeof influence === 'object' ? (influence.points || 0) : (influence || 0);
  const entry = (sim?.factions || []).find(f => String(f.id).toUpperCase() === up);
  return {
    id: entry?.id || factionId,
    alive: entry ? entry.alive !== false : true,
    planets: planets.length,
    fleets: fleets.length,
    bases: bases.length,
    influence: points,
    credits: entry?.credits ?? 0,
    extinct: !!entry && entry.alive === false
  };
}

/** Resumen de todas las facciones para HUD/misiones (sin referencias vivas). */
export function describePlayerStanding(sim, pilot, reputations = {}) {
  const pid = getPlayerFactionId(pilot);
  if (!pid) return { ok: false, reason: 'pilot has no faction' };
  const def = getFaction(pid);
  const others = factionIds().filter(id => id !== pid).map(id => {
    const rel = sim?.relations?.[pid + '|' + id] ?? sim?.relations?.[id + '|' + pid] ?? 2;
    return { id, relation: rel, reputation: reputations[id.toUpperCase()] || 0 };
  });
  return {
    ok: true,
    faction: pid,
    name: def?.name || pid,
    category: def?.category || null,
    territoryMode: def?.capabilities?.territoryMode || null,
    presence: sim ? factionPresence(sim, pid) : null,
    others
  };
}
