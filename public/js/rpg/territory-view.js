// RPG Fase 4 — insignias de territorio para el mapa original.
//
// Puro y testeable: calcula Map(index -> {war, presences, fleet, inbound, bases})
// desde getPlanetDetails(). El visor (game/galaxymap.js:setBadges) solo repinta
// etiquetas; nunca reconstruye la escena. Colores desde factions.js.
import { getPlanetDetails } from './galaxy-info.js';

// Símbolos configurables (deben coincidir con drawLabels del visor).
export const BADGE_SYMBOLS = {
  war: '[WAR]',
  inbound: '→',
  fleet: '·F',
  presence: '+',
  base: '◆'
};

export function planetBadge(detail) {
  if (!detail || detail.background) return null;
  const others = (detail.factionsPresent || []).filter(f => f.id !== detail.owner);
  // Conflicto LOCAL (flotas en camino), no guerra estratégica del dueño:
  // evita pintar [WAR] en todos los planetas de una facción en guerra.
  // La guerra estratégica sigue en el panel (diplomacy/conflict.atWar).
  const inbound = detail.conflict?.inboundFleets || 0;
  return {
    war: inbound > 0,
    presences: others.length,
    // IDs presentes (máx 3) para pintarlos con el color de cada facción.
    presenceIds: others.slice(0, 3).map(f => f.id),
    fleet: detail.military?.fleet || 0,
    inbound,
    bases: detail.installations?.known || 0
  };
}

/** Badges para todos los planetas seleccionables (solo cambia lo visual). */
export function computeBadges(galaxy, sim, pilot, owners = null) {
  const out = new Map();
  for (const p of galaxy?.planets || []) {
    if (p.background || p.selectable === false) continue;
    const d = getPlanetDetails(galaxy, sim, pilot, p.index, owners);
    if (!d) continue;
    const b = planetBadge(d);
    if (b && (b.war || b.presences > 0 || b.fleet > 0 || b.inbound > 0 || b.bases > 0)) out.set(p.index, b);
  }
  return out;
}
