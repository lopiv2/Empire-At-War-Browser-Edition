// HITO 6 - strategic tick: income, builds, diplomacy, fleet movement, war.
//
// One tick = one day. Every decision is seeded and logged, so the same seed
// + tick count replays the same history. Numbers are HITO 6 demo tuning, not
// vanilla balance: the point is a living, persistent galaxy, wired to the
// real planet map.
import { REL_WAR, REL_NEUTRAL, REL_ALLY, FLEET_SPEED, relationOf, setRelation, factionOf, planetOf } from './model.js';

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
    if (f && f.alive !== false) f.credits += p.credit;
  }
  // Sindicatos/redes e insurgentes: sifón por influencia y bases, sin planetas.
  g.bases ||= [];
  g.influence ||= {};
  for (const f of g.factions) {
    if (f.alive === false || f.canTrade === false) continue;
    if (f.canOwnPlanets) continue;
    const pts = g.influence[f.id]?.points || 0;
    const bases = g.bases.filter(b => b.owner === f.id).length;
    f.credits += pts * 5 + bases * 20;
  }
}

function build(g) {
  g.bases ||= [];
  g.influence ||= {};
  for (const f of g.factions) {
    if (f.alive === false) continue;
    // Potencias sin planetas: crecen en influencia y bases (sin owner planetario).
    if (!f.canOwnPlanets) {
      if (f.canOwnBases === false && f.canHaveFleets === false) continue;
      const projects = 2;
      for (let b = 0; b < projects; b++) {
        if (f.credits < BUILD_FORT_COST) break;
        const owned = g.bases.filter(x => x.owner === f.id).length;
        if (f.canOwnBases && owned < 3) {
          f.credits -= BUILD_FORT_COST;
          g.bases.push({ id: `B${g.bases.length + 1}`, owner: f.id, planet: null, kind: f.territoryMode || 'base' });
          log(g, { kind: 'base', owner: f.id, bases: owned + 1 });
        } else {
          f.credits -= BUILD_FORT_COST;
          g.influence[f.id] ||= { points: 0 };
          g.influence[f.id].points++;
        }
      }
      continue;
    }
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
    if (f.alive === false) continue;
    // Redes/insurgencias sin planetas: golpes de influencia abstractos (sin flotas).
    if (!f.canOwnPlanets) {
      const foes = g.factions.filter(h => h.id !== f.id && h.alive !== false && relationOf(g, f.id, h.id) === REL_WAR);
      if (!foes.length) continue;
      if (rand() < 0.08 && (g.influence[f.id]?.points || 0) > 0) {
        const prey = foes[Math.floor(rand() * foes.length)];
        g.influence[f.id].points = Math.max(0, g.influence[f.id].points - 1);
        if (prey.credits > 0) {
          const loot = Math.min(50, prey.credits);
          prey.credits -= loot;
          f.credits += loot;
          log(g, { kind: 'raid', from: f.id, to: prey.id, strength: 1, owner: f.id, abstract: true });
        }
      }
      continue;
    }
    if (f.canDeclareWar === false) continue;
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
    if (f.alive === false) continue;
    for (const h of g.factions) {
      if (h.alive === false) continue;
      if (f.id >= h.id) continue;
      const shareBorder = g.planets.some(p => p.owner === f.id && g.links[p.id].some(n => planetOf(g, n).owner === h.id));
      // Redes e influencias interactúan sin frontera planetaria (rutas/contactos).
      const networkLink = (!f.canOwnPlanets || !h.canOwnPlanets) && ((g.influence[f.id]?.points || 0) > 0 || (g.influence[h.id]?.points || 0) > 0);
      if (!shareBorder && !networkLink) continue;
      const r = relationOf(g, f.id, h.id);
      const p = shareBorder ? 0.02 : 0.005;
      if (r !== REL_WAR && r !== REL_ALLY && rand() < p) {
        if (f.canDeclareWar !== false && h.canDeclareWar !== false) {
          setRelation(g, f.id, h.id, REL_WAR);
          g.wars[f.id + '|' + h.id] = g.day;
          log(g, { kind: 'war', between: [f.id, h.id] });
        }
      } else if (r === REL_WAR) {
        const key = [f.id, h.id].sort().join('|');
        const started = g.wars[key] ?? g.wars[[h.id, f.id].sort().join('|')] ?? g.day;
        if (g.day - started > 30 && rand() < 0.05) {
          setRelation(g, f.id, h.id, REL_NEUTRAL);
          log(g, { kind: 'peace', between: [f.id, h.id] });
        }
      } else if (r === REL_NEUTRAL && rand() < 0.01) {
        setRelation(g, f.id, h.id, REL_ALLY);
        log(g, { kind: 'alliance', between: [f.id, h.id] });
      } else if (r === REL_ALLY && rand() < 0.005) {
        setRelation(g, f.id, h.id, REL_NEUTRAL);
        log(g, { kind: 'alliance-end', between: [f.id, h.id] });
      }
    }
  }
  // Desaparición dinámica: potencias planetarias sin planetas, flotas ni
  // influencia desaparecen; las redes sobreviven con influencia/bases.
  for (const f of g.factions) {
    if (f.alive === false) continue;
    const planets = g.planets.filter(p => p.owner === f.id).length;
    const fleets = g.fleets.filter(x => x.owner === f.id).length;
    const bases = (g.bases || []).filter(b => b.owner === f.id).length;
    const pts = g.influence?.[f.id]?.points || 0;
    if (planets === 0 && fleets === 0 && bases === 0 && pts === 0) {
      f.alive = false;
      log(g, { kind: 'eliminated', faction: f.id });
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
    log: g.log.slice(-50),
    influence: Object.fromEntries(Object.entries(g.influence || {}).map(([k, v]) => [k, { ...v }])),
    bases: (g.bases || []).map(b => ({ ...b }))
  };
}

export function restoreGalaxy(s) {
  const g = {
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
    log: (s.log || []).slice(-200),
    influence: Object.fromEntries(Object.entries(s.influence || {}).map(([k, v]) => [k, { ...v }])),
    bases: (s.bases || []).map(b => ({ ...b }))
  };
  // Migración honesta de saves HITO 6 (sin influence/bases/capabilities).
  for (const f of g.factions) {
    f.alive ??= true;
    g.influence[f.id] ||= { points: 0 };
  }
  return g;
}
