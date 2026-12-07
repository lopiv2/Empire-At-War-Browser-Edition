// HITO 6 + FASE 4 - persistent galaxy state: planets, factions, relations, fleets.
//
// The state is plain JSON: snapshot/restore is a deep copy. Planet owners
// start in contiguous map blocks (sorted by x) so borders look sane.
// Relations mirror galacticrelation.js codes: 1 = war, 2 = neutral, 0 = ally/self.
// FASE 4: las 15 facciones del catálogo conviven. Solo las que tienen
// canOwnPlanets reciben planetas; sindicatos (network), bases (base) e
// insurgencias (influence) operan con influencia/bases sin owner planetario.
// Los saves viejos (3 facciones, sin influence/bases) migran sin redistribuir.
import { initialRivalries } from './data.js';
import { getFaction } from '../factions.js';

export const REL_WAR = 1;
export const REL_NEUTRAL = 2;
export const REL_ALLY = 0;
export const NEIGHBORS = 3; // links per planet (nearest by map distance)
export const FLEET_SPEED = 60; // map units per day
export const START_CREDITS = 5000;
// FASE 5: la sim con influence/bases/capabilities es v2; v1 (HITO 6) migra.
export const GALAXY_SAVE_VERSION = 2;
export const GALAXY_SAVE_LEGACY_VERSION = 1;

/** Validador central: acepta v1 (sin influence) y v2. */
export function validateGalaxySave(s) {
  if (!s || typeof s !== 'object') return { ok: false, reason: 'not an object' };
  if (s.version !== GALAXY_SAVE_VERSION && s.version !== GALAXY_SAVE_LEGACY_VERSION)
    return { ok: false, reason: `bad version (want ${GALAXY_SAVE_VERSION} or ${GALAXY_SAVE_LEGACY_VERSION})` };
  if (!Array.isArray(s.planets)) return { ok: false, reason: 'bad shape' };
  return { ok: true, version: s.version, savedAt: s.savedAt || null };
}

const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export function linkPlanets(planets) {
  const links = {};
  for (const p of planets) {
    links[p.id] = planets
      .filter(q => q.id !== p.id)
      .map(q => ({ id: q.id, d: dist2(p, q) }))
      .sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1))
      .slice(0, NEIGHBORS)
      .map(e => e.id);
  }
  return links;
}

export function createGalaxy(data, seed = 1, factionIds = null) {
  const ids = factionIds || data.factions.slice(0, 3);
  const factions = ids.map(id => factionState(id));
  // Solo las potencias con canOwnPlanets reciben planetas iniciales.
  const owners = factions.filter(f => f.canOwnPlanets);
  const holders = owners.length ? owners : factions;
  const planets = [...data.planets].sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : 1));
  const per = Math.max(1, Math.floor(planets.length / holders.length));
  const states = planets.map((p, i) => ({
    id: p.id,
    name: p.name,
    owner: holders[Math.min(holders.length - 1, Math.floor(i / per))].id,
    fort: Math.min(9, (p.spaceBase || 0) + (p.groundBase || 0)),
    fleet: 2,
    credit: p.credit,
    x: p.x,
    y: p.y,
    terrain: p.terrain
  }));
  const relations = {};
  const setRel = (a, b, r) => {
    relations[a + '|' + b] = r;
    relations[b + '|' + a] = r;
  };
  for (const f of factions) for (const g of factions) if (f.id !== g.id) setRel(f.id, g.id, REL_NEUTRAL);
  for (const [a, b] of initialRivalries(factions.map(f => f.id))) {
    if (hasFaction(factions, a) && hasFaction(factions, b)) setRel(a, b, REL_WAR);
  }
  for (const [a, b] of catalogWars(factions.map(f => f.id))) setRel(a, b, REL_WAR);
  for (const [a, b] of catalogAllies(factions.map(f => f.id))) {
    if (relationOf({ relations }, a, b) !== REL_WAR) setRel(a, b, REL_ALLY);
  }
  const wars = {};
  for (const [a, b] of initialRivalries(factions.map(f => f.id))) {
    if (hasFaction(factions, a) && hasFaction(factions, b)) wars[[a, b].sort().join('|')] = 0;
  }
  for (const [a, b] of catalogWars(factions.map(f => f.id))) wars[[a, b].sort().join('|')] ??= 0;
  // Presencia inicial honesta: las redes/bases/influencias empiezan con
  // influencia y (si pueden) una base abstracta, sin planetas inventados.
  const influence = Object.fromEntries(
    factions.map(f => [f.id, { points: f.canOwnPlanets ? 0 : 5 }])
  );
  const bases = factions
    .filter(f => !f.canOwnPlanets && f.canOwnBases)
    .map((f, i) => ({ id: `B${i + 1}`, owner: f.id, planet: null, kind: f.territoryMode || 'base' }));
  return {
    seed: seed >>> 0,
    day: 0,
    planets: states,
    factions,
    relations,
    links: linkPlanets(states),
    fleets: [],
    nextFleet: 1,
    wars,
    cooldown: {},
    log: [],
    influence,
    bases
  };
}

const hasFaction = (factions, id) => factions.some(f => f.id === id);

function factionState(id) {
  const def = getFaction(id);
  return {
    id,
    credits: START_CREDITS,
    alive: true,
    territoryMode: def?.capabilities?.territoryMode || 'planet',
    canOwnPlanets: def?.capabilities?.canOwnPlanets ?? true,
    canOwnBases: def?.capabilities?.canOwnBases ?? true,
    canHaveFleets: def?.capabilities?.canHaveFleets ?? true,
    canTrade: def?.capabilities?.canTrade ?? true,
    canDeclareWar: def?.capabilities?.canDeclareWar ?? true
  };
}

function catalogWars(ids) {
  const up = new Set(ids.map(s => String(s).toUpperCase()));
  const out = [];
  for (const id of ids) {
    const def = getFaction(id);
    if (!def) continue;
    for (const e of def.relations?.enemies || []) {
      const hit = ids.find(x => String(x).toUpperCase() === String(e).toUpperCase());
      if (hit && up.has(String(e).toUpperCase())) out.push([id, hit]);
    }
  }
  return out;
}

function catalogAllies(ids) {
  const out = [];
  for (const id of ids) {
    const def = getFaction(id);
    if (!def) continue;
    for (const a of def.relations?.allies || []) {
      const hit = ids.find(x => String(x).toUpperCase() === String(a).toUpperCase());
      if (hit) out.push([id, hit]);
    }
  }
  return out;
}

/** Añade una facción del catálogo a una sim existente (migración sin redistribuir). */
export function ensureFaction(g, id) {
  const def = getFaction(id);
  if (!def) return null;
  let f = g.factions.find(x => x.id === id);
  if (!f) {
    f = factionState(id);
    g.factions.push(f);
  }
  f.alive ??= true;
  g.influence ||= {};
  if (!f.canOwnPlanets && (g.influence[id]?.points || 0) === 0) g.influence[id] = { points: 5 };
  else g.influence[id] ||= { points: 0 };
  g.bases ||= [];
  if (!f.canOwnPlanets && f.canOwnBases && !g.bases.some(b => b.owner === id)) {
    g.bases.push({ id: `B${g.bases.length + 1}`, owner: id, planet: null, kind: f.territoryMode || 'base' });
  }
  for (const h of g.factions) {
    if (h.id === id) continue;
    const key = id + '|' + h.id;
    if (!(key in g.relations)) {
      let r = REL_NEUTRAL;
      const enemies = [...(def.relations?.enemies || [])].map(String).map(s => s.toUpperCase());
      const allies = [...(def.relations?.allies || [])].map(String).map(s => s.toUpperCase());
      const other = getFaction(h.id);
      const otherEnemies = [...(other?.relations?.enemies || [])].map(String).map(s => s.toUpperCase());
      if (enemies.includes(h.id.toUpperCase()) || otherEnemies.includes(id.toUpperCase())) r = REL_WAR;
      else if (allies.includes(h.id.toUpperCase())) r = REL_ALLY;
      g.relations[id + '|' + h.id] = r;
      g.relations[h.id + '|' + id] = r;
      if (r === REL_WAR) g.wars[[id, h.id].sort().join('|')] ??= g.day || 0;
    }
  }
  return f;
}

/** Migra una sim vieja (3 facciones, sin influence/bases) al catálogo de 15. */
export function migrateSimToCatalog(g, ids = null) {
  if (!g || typeof g !== 'object') return g;
  g.influence ||= {};
  g.bases ||= [];
  for (const f of g.factions) {
    const def = getFaction(f.id);
    f.alive ??= true;
    f.territoryMode ??= def?.capabilities?.territoryMode || 'planet';
    f.canOwnPlanets ??= def?.capabilities?.canOwnPlanets ?? true;
    f.canOwnBases ??= def?.capabilities?.canOwnBases ?? true;
    f.canHaveFleets ??= def?.capabilities?.canHaveFleets ?? true;
    f.canTrade ??= def?.capabilities?.canTrade ?? true;
    f.canDeclareWar ??= def?.capabilities?.canDeclareWar ?? true;
    g.influence[f.id] ||= { points: 0 };
  }
  return g;
}

export const relationOf = (g, a, b) => (a === b ? 0 : (g.relations[a + '|' + b] ?? REL_NEUTRAL));

export function setRelation(g, a, b, r) {
  g.relations[a + '|' + b] = r;
  g.relations[b + '|' + a] = r;
}

export const factionOf = (g, id) => g.factions.find(f => f.id === id);
export const planetOf = (g, id) => g.planets.find(p => p.id === id);
