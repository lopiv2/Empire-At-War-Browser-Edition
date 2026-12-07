// RPG Fase 2 — capa reutilizable sobre el mapa galáctico ORIGINAL.
//
// No duplica planetas, coordenadas ni rutas: envuelve GalaxyMapView
// (game/galaxymap.js) con datos de galaxy-source + colores del catálogo.
// Import dinámico del visor para no acoplar el núcleo RPG a game/* en estático.
import { loadOriginalGalaxy, applySimToGalaxy } from './galaxy-source.js';
import { getFaction } from './factions.js';

let ViewClass = null;
async function viewClass() {
  if (!ViewClass) {
    const m = await import('../game/galaxymap.js');
    ViewClass = m.GalaxyMapView;
  }
  return ViewClass;
}

const hexToRgb = hex => {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

/** Color por facción: las 3 originales usan el db del juego (Color de
 * Factions.xml: Rebel rojo, Empire azul, Underworld amarillo). El catálogo
 * solo aporta color a las 12 nuevas, que no tienen entrada en el db.
 * Devolver null deja que el visor use el db (comportamiento Conquest). */
export function rpgColorProvider(owner) {
  const up = String(owner || '').toUpperCase();
  if (up === 'EMPIRE' || up === 'REBEL' || up === 'UNDERWORLD' || up === 'NEUTRAL') return null;
  const def = getFaction(owner);
  return hexToRgb(def?.color) || null;
}

/**
 * Inicializa el mapa RPG sobre la galaxia original.
 * @returns {{galaxy, db, view, owners, missing, fallbacks, refresh}}
 */
export async function initRpgMap(container, { campaign = '', getOwner = null, onSelect = null } = {}) {
  const { galaxy, db, data } = await loadOriginalGalaxy(campaign);
  const Cls = await viewClass();
  const owners = new Map(galaxy.planets.map(p => [p.index, p.owner || null]));
  const view = new Cls({
    container,
    planets: galaxy.planets.map(p => ({ ...p, pos: [...p.pos] })),
    routes: galaxy.routes,
    lines: data?.lines || null,
    getOwner: getOwner || (p => owners.get(p.index) ?? p.owner ?? null),
    onSelect,
    colorProvider: rpgColorProvider
  });
  await view.init();
  const api = {
    galaxy,
    db,
    data,
    view,
    owners,
    missing: [],
    fallbacks: [],
    refresh(sim) {
      return refreshRpgMap(api, sim);
    }
  };
  return api;
}

/** Aplica la sim al visor sin reconstruir la escena (setOwners+setFleets). */
export function refreshRpgMap(api, sim) {
  const { owners, missing, fallbacks, applied } = applySimToGalaxy(api.galaxy, sim);
  api.owners = owners;
  api.missing = missing;
  api.fallbacks = fallbacks;
  api.view.setOwners(owners);
  if (sim) {
    api.view.setFleets((sim.fleets || []).map(f => ({ ...f, owner: f.owner })));
  } else {
    api.view.setFleets([]);
  }
  return { owners, missing, fallbacks, applied };
}

/** Refresca solo las insignias (guerra/influencia/flotas/bases). */
export async function refreshTerritoryBadges(api, sim, pilot = null) {
  const { computeBadges } = await import('./territory-view.js');
  const badges = computeBadges(api.galaxy, sim, pilot, api.owners);
  api.view.setBadges(badges);
  return badges;
}
