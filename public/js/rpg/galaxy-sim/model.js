// HITO 6 - persistent galaxy state: planets, factions, relations, fleets.
//
// The state is plain JSON: snapshot/restore is a deep copy. Planet owners
// start in contiguous map blocks (sorted by x) so borders look sane.
// Relations mirror galacticrelation.js codes: 1 = war, 2 = neutral.
import { initialRivalries } from './data.js';

export const REL_WAR = 1;
export const REL_NEUTRAL = 2;
export const NEIGHBORS = 3; // links per planet (nearest by map distance)
export const FLEET_SPEED = 60; // map units per day
export const START_CREDITS = 5000;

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
  const factions = (factionIds || data.factions.slice(0, 3)).map(id => ({ id, credits: START_CREDITS }));
  const planets = [...data.planets].sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : 1));
  const per = Math.max(1, Math.floor(planets.length / factions.length));
  const states = planets.map((p, i) => ({
    id: p.id,
    name: p.name,
    owner: factions[Math.min(factions.length - 1, Math.floor(i / per))].id,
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
  for (const [a, b] of initialRivalries(factions.map(f => f.id))) setRel(a, b, REL_WAR);
  const wars = {};
  for (const [a, b] of initialRivalries(factions.map(f => f.id))) wars[[a, b].sort().join('|')] = 0;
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
    log: []
  };
}

export const relationOf = (g, a, b) => (a === b ? 0 : (g.relations[a + '|' + b] ?? REL_NEUTRAL));

export function setRelation(g, a, b, r) {
  g.relations[a + '|' + b] = r;
  g.relations[b + '|' + a] = r;
}

export const factionOf = (g, id) => g.factions.find(f => f.id === id);
export const planetOf = (g, id) => g.planets.find(p => p.id === id);
