// HITO 6 - strategic tick: income, builds, diplomacy, fleet movement, war.
//
// One tick = one day. Every decision is seeded and logged, so the same seed
// + tick count replays the same history. Numbers are HITO 6 demo tuning, not
// vanilla balance: the point is a living, persistent galaxy, wired to the
// real planet map.
import { REL_WAR, REL_NEUTRAL, FLEET_SPEED, relationOf, setRelation, factionOf, planetOf } from './model.js';

export const BUILD_FLEET_COST = 100; // credits per strength point
export const BUILD_FORT_COST = 150; // credits per fort point
export const MAX_FORT = 9;
export const CONQUEST_COOLDOWN = 6; // days a fresh conquest cannot be raided
export const LOG_MAX = 200;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function log(g, entry) {
  g.log.push({ day: g.day, ...entry });
  if (g.log.length > LOG_MAX) g.log.splice(0, g.log.length - LOG_MAX);
}

function income(g) {
  for (const p of g.planets) {
    const f = factionOf(g, p.owner);
    if (f) f.credits += p.credit;
  }
}

function build(g) {
  for (const f of g.factions) {
    const mine = g.planets.filter(p => p.owner === f.id);
    if (!mine.length) continue;
    // Big powers run more projects; the border always eats first.
    const projects = Math.min(2 + Math.floor(mine.length / 10), 8);
    for (let b = 0; b < projects; b++) {
      const at = mine
        .map(p => ({ p, threat: g.links[p.id].filter(n => planetOf(g, n).owner !== f.id).length }))
        .sort((x, y) => y.threat - x.threat || x.p.fort - y.p.fort)[0].p;
      if (f.credits >= BUILD_FLEET_COST) {
        f.credits -= BUILD_FLEET_COST;
        at.fleet = (at.fleet || 0) + 1;
      } else if (at.fort < MAX_FORT && f.credits >= BUILD_FORT_COST) {
        f.credits -= BUILD_FORT_COST;
        at.fort++;
      } else break;
    }
  }
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function launchRaids(g, rand) {
  for (const f of g.factions) {
    const sources = g.planets.filter(p => p.owner === f.id && (p.fleet || 0) > 2);
    for (const s of sources) {
      // Weakest reachable enemy first, and only with local superiority:
      // no more daily suicide runs into fortresses.
      const foes = g.links[s.id]
        .map(planetOf.bind(null, g))
        .filter(q => q.owner !== f.id && relationOf(g, f.id, q.owner) === REL_WAR)
        .filter(q => g.day - (g.cooldown?.[q.id] ?? -99) >= CONQUEST_COOLDOWN)
        .map(q => ({ q, defense: q.fort + Math.floor((q.fleet || 0) / 2) }))
        .sort((a, b) => a.defense - b.defense);
      if (!foes.length) continue;
      const { q: prey, defense } = foes[0];
      // Armadas scale with the faction: rich powers send real fleets.
      const strength = Math.min(s.fleet - 1, 6 + Math.floor(s.fleet / 8));
      if (strength < 2 || strength <= defense) continue;
      s.fleet -= strength;
      const eta = Math.max(1, Math.ceil(dist(s, prey) / FLEET_SPEED));
      g.fleets.push({ id: `F${g.nextFleet++}`, owner: f.id, from: s.id, at: s.id, to: prey.id, strength, eta });
      log(g, { kind: 'raid', from: s.id, to: prey.id, strength, owner: f.id });
      break; // one raid per faction per day keeps wars readable
    }
  }
}

function moveFleets(g) {
  for (const f of [...g.fleets]) {
    if (--f.eta > 0) continue;
    f.at = f.to;
    const target = planetOf(g, f.to);
    if (!target || target.owner === f.owner) {
      g.fleets.splice(g.fleets.indexOf(f), 1);
      continue; // arrived home / already ours
    }
    const defense = target.fort + Math.floor((target.fleet || 0) / 2);
    if (f.strength > defense) {
      const before = target.owner;
      target.owner = f.owner;
      target.fleet = Math.max(1, Math.ceil(f.strength / 2));
      target.fort = Math.max(0, target.fort - 1);
      (g.cooldown ||= {})[target.id] = g.day;
      log(g, { kind: 'conquest', planet: target.id, from: before, to: f.owner });
    } else {
      target.fort = Math.max(0, target.fort - 1);
      log(g, { kind: 'repulsed', planet: target.id, by: target.owner, attacker: f.owner });
    }
    g.fleets.splice(g.fleets.indexOf(f), 1);
  }
}

function diplomacy(g, rand) {
  for (const f of g.factions) {
    for (const h of g.factions) {
      if (f.id >= h.id) continue;
      const shareBorder = g.planets.some(p => p.owner === f.id && g.links[p.id].some(n => planetOf(g, n).owner === h.id));
      if (!shareBorder) continue;
      const r = relationOf(g, f.id, h.id);
      if (r !== REL_WAR && rand() < 0.02) {
        setRelation(g, f.id, h.id, REL_WAR);
        g.wars[f.id + '|' + h.id] = g.day;
        log(g, { kind: 'war', between: [f.id, h.id] });
      } else if (r === REL_WAR) {
        const key = [f.id, h.id].sort().join('|');
        const started = g.wars[key] ?? g.wars[[h.id, f.id].sort().join('|')] ?? g.day;
        if (g.day - started > 30 && rand() < 0.05) {
          setRelation(g, f.id, h.id, REL_NEUTRAL);
          log(g, { kind: 'peace', between: [f.id, h.id] });
        }
      }
    }
  }
}

/** Advance the galaxy by dtDays (whole days). Returns the new day. */
export function tickGalaxy(g, dtDays = 1) {
  const steps = Math.max(1, Math.round(dtDays));
  for (let i = 0; i < steps; i++) {
    g.day++;
    const rand = rng(g.seed + g.day * 7919); // per-day stream: 1xN == Nx1
    income(g);
    build(g);
    launchRaids(g, rand);
    moveFleets(g);
    diplomacy(g, rand);
  }
  return g.day;
}

/** Plain snapshot for saves. */
export function summarizeGalaxy(g) {
  return {
    seed: g.seed,
    day: g.day,
    planets: g.planets.map(p => ({ ...p })),
    factions: g.factions.map(f => ({ ...f })),
    relations: { ...g.relations },
    links: g.links,
    fleets: g.fleets.map(f => ({ ...f })),
    nextFleet: g.nextFleet,
    wars: { ...g.wars },
    cooldown: { ...(g.cooldown || {}) },
    log: g.log.slice(-50)
  };
}

export function restoreGalaxy(s) {
  return {
    seed: s.seed,
    day: s.day || 0,
    planets: (s.planets || []).map(p => ({ ...p })),
    factions: (s.factions || []).map(f => ({ ...f })),
    relations: { ...(s.relations || {}) },
    links: s.links || {},
    fleets: (s.fleets || []).map(f => ({ ...f })),
    nextFleet: s.nextFleet || 1,
    wars: { ...(s.wars || {}) },
    cooldown: { ...(s.cooldown || {}) },
    log: (s.log || []).slice(-200)
  };
}
