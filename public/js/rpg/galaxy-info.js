// RPG Fase 2 — consulta de planetas sobre datos ORIGINALES + sim RPG.
//
// Puro y testeable en Node: sin Three, sin DOM, sin game/*.
// Combina: galaxia original (startingGalaxy), sim (dueños/influencia/bases),
// piloto (facción) y catálogo (15). No decide control: solo informa.
import { getFaction, resolveFactionId } from './factions.js';
import { getPlayerFactionId, factionPresence } from './faction-integration.js';

const up = s => String(s || '').toUpperCase();

/** Entrada sim de un planeta original por TYPE.NAME (ver galaxy-source). */
export function simPlanetFor(galaxy, sim, index) {
  const p = galaxy?.planets?.[index];
  if (!p) return null;
  const key = up(p.type?.name || p.name);
  return sim?.planets?.find(q => up(q.id) === key) || null;
}

/** Dueño efectivo: sim cuando existe, si no campaña (igual que applySimToGalaxy). */
export function ownerAt(galaxy, sim, owners, index) {
  if (owners instanceof Map && owners.has(index)) return owners.get(index);
  const p = galaxy?.planets?.[index];
  if (!p) return null;
  if (p.background) return p.owner || null;
  return simPlanetFor(galaxy, sim, index)?.owner ?? p.owner ?? null;
}

/**
 * Información RPG consultable de un planeta (Fase 3 del mapa).
 * Nunca inventa: influencia/bases del sim, relaciones del sim+catálogo.
 * Mismo sistema de IDs que la creación (resolveFactionId/getFaction).
 */
export function getPlanetDetails(galaxy, sim, pilot, index, owners = null) {
  const p = galaxy?.planets?.[index];
  if (!p) return null;
  const pid = getPlayerFactionId(pilot);
  const owner = ownerAt(galaxy, sim, owners, index);
  const s = simPlanetFor(galaxy, sim, index);
  const routes = (galaxy?.routes || []).filter(r => r.a === index || r.b === index);
  const routeTo = routes.map(r => (r.a === index ? r.b : r.a));
  const ownerDef = getFaction(owner);
  const playerDef = getFaction(pid);
  const relation = !pid || !owner ? null : sim?.relations?.[pid + '|' + owner] ?? sim?.relations?.[owner + '|' + pid] ?? 2;
  const influence = sim?.influence || {};
  const planetId = up(p.type?.name || p.name);
  const bases = (sim?.bases || []).filter(b => {
    if (b.planet != null) return up(b.planet) === planetId;
    return false;
  });
  const abstractBases = (sim?.bases || []).filter(b => b.owner === owner && b.planet == null).length;
  const access = pilotAccess({ owner, relation, background: !!p.background, selectable: p.selectable !== false });
  const diplomacy = ownerDiplomacy(sim, owner);
  const conflict = planetConflict(sim, planetId, s, diplomacy);
  const factionsPresent = factionsOnPlanet(galaxy, sim, index, owner, routes.length);
  return {
    index,
    id: up(p.type?.name || p.name),
    name: p.name,
    pos: [...(p.pos || [0, 0, 0])],
    radius: p.radius ?? null,
    background: !!p.background,
    selectable: p.selectable !== false && !p.background,
    owner,
    ownerName: ownerDef?.name || owner,
    ownerCategory: ownerDef?.category || null,
    ownerTerritoryMode: ownerDef?.capabilities?.territoryMode || null,
    playerFaction: pid,
    playerRelation: relation,
    playerRelationLabel: relation === 1 ? 'war' : relation === 0 ? (pid && owner && up(pid) === up(owner) ? 'self' : 'allied') : relation === 2 ? 'neutral' : 'unknown',
    military: s ? { fleet: s.fleet || 0, fort: s.fort || 0, credit: s.credit || 0 } : null,
    installations: { known: bases.length, abstractOwnerBases: abstractBases, tradeRoutes: routes.length },
    influence: {
      ownerPoints: influence[owner]?.points ?? influence[up(owner)]?.points ?? 0,
      byFaction: Object.fromEntries(Object.entries(influence).map(([k, v]) => [k, v?.points || 0]))
    },
    diplomacy,
    conflict,
    factionsPresent,
    presence: owner ? factionPresence(sim, owner) : null,
    routes: { count: routes.length, to: routeTo },
    access,
    structures: {
      station: p.station?.name || p.station || null,
      stationOwner: p.stationOwner || null,
      ground: (p.groundStructures || []).length,
      orbital: (p.orbitalStructures || []).length,
      garrison: (p.garrison || []).length
    },
    playerStanding: playerDef ? { faction: pid, name: playerDef.name, category: playerDef.category } : null,
    // Detalle original (nombres, no solo conteos) para la vista con zoom.
    detail: {
      stationName: p.station?.name || (typeof p.station === 'string' ? p.station : null) || null,
      stationOwner: p.stationOwner || null,
      spaceLevel: p.spaceLevel ?? null,
      groundLevel: p.groundLevel ?? null,
      groundNames: (p.groundStructures || []).map(u => u?.type?.name || u?.type || u).filter(Boolean).map(String).slice(0, 8),
      orbitalNames: (p.orbitalStructures || []).map(u => u?.type?.name || u?.type || u).filter(Boolean).map(String).slice(0, 8),
      garrisonNames: (p.garrison || []).map(u => u?.type?.name || u?.type || u).filter(Boolean).map(String).slice(0, 8),
      income: s?.credit ?? 0,
      terrain: (() => { try { return p.type?.str?.('Terrain') || s?.terrain || null; } catch { return s?.terrain || null; } })()
    }
  };
}

function pilotAccess({ owner, relation, background, selectable }) {
  if (background || !selectable) return { canVisit: false, canTravel: false, reason: 'not selectable' };
  if (!owner) return { canVisit: true, canTravel: true, reason: 'unowned' };
  if (relation === 1) return { canVisit: false, canTravel: false, reason: 'at war' };
  return { canVisit: true, canTravel: true, reason: 'open' };
}

/** Estado diplomático del propietario: guerras y alianzas desde la sim (solo vivas). */
function ownerDiplomacy(sim, owner) {
  if (!owner || !sim?.relations) return { wars: [], allies: [], neutral: [] };
  const wars = [];
  const allies = [];
  const neutral = [];
  for (const f of sim.factions || []) {
    if (f.alive === false) continue;
    if (up(f.id) === up(owner)) continue;
    const r = sim.relations[owner + '|' + f.id] ?? sim.relations[f.id + '|' + owner] ?? 2;
    if (r === 1) wars.push(f.id);
    else if (r === 0) allies.push(f.id);
    else neutral.push(f.id);
  }
  return { wars, allies, neutral };
}

/** Estado de conflicto de un planeta: guerra del dueño + flotas en camino. */
function planetConflict(sim, planetId, simPlanet, diplomacy) {
  const inbound = (sim?.fleets || []).filter(f => up(f.to) === up(planetId));
  return {
    atWar: (diplomacy?.wars || []).length > 0,
    enemies: diplomacy?.wars || [],
    inboundFleets: inbound.length,
    inbound: inbound.map(f => ({ owner: f.owner, strength: f.strength || 0, eta: f.eta ?? null })),
    fort: simPlanet?.fort || 0,
    fleet: simPlanet?.fleet || 0
  };
}

/**
 * Quién tiene presencia en un planeta sin inventar propiedad.
 * - owner: potencia territorial con owner planetario.
 * - route: sindicatos (network) con influencia>0 en mundos con rutas.
 * - operations: bases (base) con capacidad global, sin localizar.
 * - influence: insurgentes (influence) con puntos>0, células no localizadas.
 * Las regionales sin planetas no listan presencia local.
 */
function factionsOnPlanet(galaxy, sim, index, owner, routeCount) {
  const out = [];
  if (owner) {
    const def = getFaction(owner);
    out.push({
      id: owner,
      name: def?.name || owner,
      category: def?.category || null,
      mode: def?.capabilities?.canOwnPlanets ? 'owner' : 'holder',
      detail: def?.capabilities?.canOwnPlanets ? 'territorial control' : 'non-planet holder (see influence)'
    });
  }
  for (const f of sim?.factions || []) {
    if (up(f.id) === up(owner)) continue;
    if (f.alive === false) continue;
    const def = getFaction(f.id);
    if (!def) continue;
    const pts = sim?.influence?.[f.id]?.points || sim?.influence?.[up(f.id)]?.points || 0;
    const bases = (sim?.bases || []).filter(b => b.owner === f.id).length;
    if (def.capabilities.territoryMode === 'network' && pts > 0 && routeCount > 0) {
      out.push({ id: f.id, name: def.name, category: def.category, mode: 'route', detail: `commercial presence via ${routeCount} hyperroute(s), ${pts} influence (no ownership)` });
    } else if (def.capabilities.territoryMode === 'base' && bases > 0) {
      out.push({ id: f.id, name: def.name, category: def.category, mode: 'operations', detail: `${bases} base(s) operational, location undisclosed, ${pts} influence` });
    } else if (def.capabilities.territoryMode === 'influence' && pts > 0) {
      out.push({ id: f.id, name: def.name, category: def.category, mode: 'influence', detail: `cells active, ${pts} influence (no planets held)` });
    }
  }
  return out;
}

/** Lista resumida para paneles: solo planetas seleccionables. */
export function listSelectablePlanets(galaxy, sim, owners = null) {
  return (galaxy?.planets || [])
    .filter(p => !p.background && p.selectable !== false)
    .map(p => {
      const d = getPlanetDetails(galaxy, sim, null, p.index, owners);
      return { index: p.index, id: d.id, name: d.name, owner: d.owner, routes: d.routes.count };
    });
}
