// HITO 9 - voyage rules: fuel, time, blockades, faction danger, encounters.
//
// Pure + Node-testable. No game/ imports: works on startingGalaxy() shapes
// ({planets[], routes[], links[]}) and the HITO 6 sim shape. Deterministic:
// same (seed, day, from, to, leg) => same events. Numbers are HITO 9 demo
// tuning, documented, not vanilla balance.
import { REL_WAR, relationOf } from '../galaxy-sim/model.js';

export const FUEL_ITEM = 'RPG_FUEL';
export const FUEL_PER_LEG = 4; // fuel cells per official/motor leg
export const START_FUEL = 20; // granted once when the pilot has no fuel recorded
export const FUEL_PRICE = 10; // credits per fuel cell when refuelling
export const VOYAGE_SPEED = 60; // map units per day (same scale as sim FLEET_SPEED)
export const BLOCKADE_FORT = 6; // fortified enemy world blocks transit
export const BLOCKADE_FLEET = 6; // enemy fleet strength blocking transit
export const INTERCEPT_BASE = 0.35; // leg through enemy land: interception chance
export const INTERCEPT_DEST_BONUS = 0.15; // landing on enemy land is riskier
export const ENCOUNTER_CHANCE = 0.15; // neutral leg: trader/anomaly/pirates
export const BRIBE_COST = 50;
export const SKIRMISH_DMG = [15, 30];

function stream(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const voyageRng = (seed, day, from, to, leg = 0) => stream((seed >>> 0) + day * 7919 + from * 131 + to * 17 + leg * 101);

/** Fuel lives in the explore-save inventory so old saves keep working. */
export const fuelOf = pilot => Math.max(0, Math.floor(pilot?.inventory?.items?.[FUEL_ITEM] || 0));

function itemsOf(pilot) {
  pilot.inventory ||= { items: {} };
  pilot.inventory.items ||= {};
  return pilot.inventory.items;
}

export function addFuel(pilot, units) {
  const items = itemsOf(pilot);
  items[FUEL_ITEM] = Math.max(0, Math.floor(items[FUEL_ITEM] || 0) + Math.floor(units));
  return items[FUEL_ITEM];
}

export function spendFuel(pilot, units) {
  const have = fuelOf(pilot);
  const need = Math.floor(units);
  if (need <= 0) return true;
  if (have < need) return false;
  itemsOf(pilot)[FUEL_ITEM] = have - need;
  return true;
}

export const refuelCost = units => Math.max(0, Math.floor(units)) * FUEL_PRICE;

/** Days for one leg from the engine link cost; min 1 so short hops still tick. */
export const legDays = leg => Math.max(1, Math.ceil(((leg?.cost ?? VOYAGE_SPEED) || VOYAGE_SPEED) / VOYAGE_SPEED));

export const voyageFuel = legs => (legs || []).length * FUEL_PER_LEG;
export const voyageDays = legs => (legs || []).reduce((n, l) => n + legDays(l), 0);

const ownerAt = (galaxy, sim, i) => {
  const p = galaxy.planets[i];
  if (!p) return null;
  if (sim) {
    const key = String(p.type?.name || p.name || '').toUpperCase();
    const s = sim.planets?.find(q => String(q.id).toUpperCase() === key);
    if (s) return s.owner ?? null;
  }
  return p.owner ?? null;
};

const simPlanetAt = (galaxy, sim, i) => {
  const p = galaxy.planets[i];
  if (!p || !sim) return null;
  const key = String(p.type?.name || p.name || '').toUpperCase();
  return sim.planets?.find(q => String(q.id).toUpperCase() === key) || null;
};

const atWar = (sim, faction, owner) => {
  if (!sim || !faction || !owner || faction === owner) return false;
  try {
    return relationOf(sim, faction, owner) === REL_WAR;
  } catch {
    return false;
  }
};

/**
 * Full pre-flight check. Never invents routes: path must come from the
 * caller (findPath over official links). Returns {ok, reason?, legs,
 * etaDays, fuel, danger[], blockades[]}.
 */
export function planVoyage({ galaxy, sim, pilot, faction, from, to, path }) {
  if (from < 0 || to < 0) return { ok: false, reason: 'elige origen y destino' };
  if (from === to) return { ok: false, reason: 'ya estás ahí' };
  const legs = path?.legs || [];
  if (!path?.path?.length || !legs.length) return { ok: false, reason: 'sin ruta hiperespacial oficial (no se inventan atajos)' };
  // Destination must stay selectable/landable.
  const dp = galaxy.planets[to];
  if (!dp || dp.background || dp.selectable === false) return { ok: false, reason: 'destino no aterrizable' };
  if (dp.restricted) return { ok: false, reason: `${dp.name} está restringido` };
  // Blockades: fortified enemy worlds on the way (transit or landing).
  const blockades = [];
  const danger = [];
  legs.forEach((leg, i) => {
    for (const idx of i === legs.length - 1 ? [leg.a, leg.b] : [leg.a]) {
      const owner = ownerAt(galaxy, sim, idx);
      const sp = simPlanetAt(galaxy, sim, idx);
      const fort = sp?.fort || 0;
      const fleet = sp?.fleet || 0;
      const enemy = atWar(sim, faction, owner);
      if (enemy && (fort >= BLOCKADE_FORT || fleet >= BLOCKADE_FLEET)) {
        blockades.push({ planet: galaxy.planets[idx]?.name || `#${idx}`, index: idx, fort, fleet, owner });
      } else if (enemy) {
        danger.push({ planet: galaxy.planets[idx]?.name || `#${idx}`, index: idx, kind: 'enemy' });
      }
    }
  });
  // Destination danger even when not blockaded.
  const destOwner = ownerAt(galaxy, sim, to);
  if (atWar(sim, faction, destOwner) && !danger.some(d => d.index === to) && !blockades.some(b => b.index === to)) {
    danger.push({ planet: dp.name, index: to, kind: 'enemy-dest' });
  }
  if (blockades.length) {
    const b = blockades[0];
    return { ok: false, reason: `bloqueo en ${b.planet} (fort ${b.fort} · flota ${b.fleet})`, legs, blockades, danger, etaDays: voyageDays(legs), fuel: voyageFuel(legs) };
  }
  const fuel = voyageFuel(legs);
  if (fuelOf(pilot) < fuel) return { ok: false, reason: `combustible insuficiente (${fuelOf(pilot)}/${fuel} ${FUEL_ITEM})`, legs, danger, blockades, etaDays: voyageDays(legs), fuel };
  return { ok: true, legs, danger, blockades, etaDays: voyageDays(legs), fuel };
}

/** Roll one leg event. Deterministic via rand(). Returns a plain descriptor. */
export function rollLegEvent({ rand, legDanger = false, destDanger = false }) {
  const r = rand();
  const interceptP = legDanger ? Math.min(0.6, INTERCEPT_BASE + (destDanger ? INTERCEPT_DEST_BONUS : 0)) : 0;
  if (r < interceptP) {
    const k = rand();
    if (k < 0.4) return { kind: 'intercept-outrun', days: 1, fuel: 2 };
    if (k < 0.7) return { kind: 'intercept-bribe', credits: BRIBE_COST };
    return { kind: 'intercept-fight', boardable: true, days: 2, dmg: Math.round(SKIRMISH_DMG[0] + rand() * (SKIRMISH_DMG[1] - SKIRMISH_DMG[0])) };
  }
  if (r < interceptP + ENCOUNTER_CHANCE) {
    const k = rand();
    if (k < 0.35) return { kind: 'trader', credits: 20 + Math.floor(rand() * 40) };
    if (k < 0.65) return { kind: 'anomaly', xp: 25, days: 1 };
    return { kind: 'pirates', boardable: true, dmg: 5 + Math.floor(rand() * 10), credits: 15 + Math.floor(rand() * 30) };
  }
  return { kind: 'quiet' };
}

const EVENT_TEXT = {
  'intercept-outrun': e => `Intercepción enemiga: lograste huir (−${e.fuel} combustible, +${e.days} día)`,
  'intercept-bribe': e => `Patrulla enemiga: soborno (−${e.credits} créditos)`,
  'intercept-fight': e => `Intercepción enemiga: escaramuza (−${e.dmg} casco, +${e.days} días)`,
  trader: e => `Comerciante a la deriva: vendes excedente (+${e.credits} créditos)`,
  anomaly: e => `Anomalía: la estudias (+${e.xp} XP, +${e.days} día)`,
  pirates: e => `Piratas: los ahuyentas (−${e.dmg} casco, botín +${e.credits} créditos)`,
  quiet: () => 'Tramo tranquilo, sin contactos.'
};

export const eventText = e => (EVENT_TEXT[e.kind] || EVENT_TEXT.quiet)(e);

/** Apply an event to the pilot. Returns {applied, aborted?, note}. No navigation. */
export function applyLegEvent(pilot, event) {
  pilot.player ||= { credits: 0, health: 100, maxHealth: 100, xp: 0, level: 1 };
  const p = pilot.player;
  switch (event.kind) {
    case 'intercept-outrun':
      if (!spendFuel(pilot, event.fuel)) return { applied: false, aborted: true, note: 'sin combustible para huir: viaje abortado' };
      return { applied: true, days: event.days, note: eventText(event) };
    case 'intercept-bribe':
      if ((p.credits || 0) < event.credits) {
        // Sin fondos: la patrulla abre fuego (peor que sobornar).
        const dmg = SKIRMISH_DMG[1];
        p.health = Math.max(0, (p.health ?? 100) - dmg);
        if (p.health <= 0) return { applied: true, aborted: true, days: 1, note: `Sin créditos para el soborno: te derriban (−${dmg} casco). Viaje abortado` };
        return { applied: true, aborted: true, days: 1, note: `Sin créditos para el soborno: escaramuza (−${dmg} casco). Viaje abortado` };
      }
      p.credits -= event.credits;
      return { applied: true, note: eventText(event) };
    case 'intercept-fight':
      p.health = Math.max(0, (p.health ?? 100) - event.dmg);
      if (p.health <= 0) return { applied: true, aborted: true, days: event.days, note: eventText(event) + '. Nave inutilizada: viaje abortado' };
      return { applied: true, days: event.days, note: eventText(event) };
    case 'trader':
      p.credits = (p.credits || 0) + event.credits;
      return { applied: true, note: eventText(event) };
    case 'anomaly':
      p.xp = (p.xp || 0) + event.xp;
      return { applied: true, days: event.days, note: eventText(event) };
    case 'pirates': {
      p.health = Math.max(0, (p.health ?? 100) - event.dmg);
      p.credits = (p.credits || 0) + event.credits;
      if (p.health <= 0) return { applied: true, aborted: true, note: eventText(event) + '. Nave inutilizada: viaje abortado' };
      return { applied: true, note: eventText(event) };
    }
    default:
      return { applied: true, note: eventText(event) };
  }
}
