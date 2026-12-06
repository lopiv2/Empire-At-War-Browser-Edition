// HITO 5 - autonomous production/consumption network (X4-lite).
//
// Stations turn inputs into outputs each tick; independent traders then move
// surplus to deficit, which is what makes prices converge across markets.
// Everything is seeded and synchronous: same seed + same ticks => same
// universe. HITO 6 plugs real map distance/conflict into route choice.
import { ITEM_PREFIX } from '../rpg-core/inventory.js';
import { createMarket, stockOf } from './market.js';

const G = name => ITEM_PREFIX + name;

const STATION_DEFS = [
  { id: 'pit', name: 'Pit Mine', produces: { ORE: 4 }, consumes: {}, stock: { ORE: 30 } },
  { id: 'farm', name: 'Moisture Farm', produces: { FOOD: 3 }, consumes: {}, stock: { FOOD: 24 } },
  { id: 'yard', name: 'Scrapyard', produces: { PARTS: 1 }, consumes: { SCRAP: 2 }, stock: { SCRAP: 10, PARTS: 2 } },
  { id: 'depot', name: 'Fuel Depot', produces: { FUEL: 2 }, consumes: { ORE: 3 }, stock: { FUEL: 8, ORE: 12 } },
  // The explore trader's post: crafts rations for the player, eats food.
  { id: 'post', name: "Sora's Post", produces: { RATION: 1 }, consumes: { FOOD: 2 }, stock: { FOOD: 10, RATION: 8, ORE: 6, SCRAP: 6 } }
];

export const TRADER_CAPACITY = 6; // units per trader per day
export const MAX_LOG = 60;

/** mulberry32: deterministic per-sector variance (integer-exact everywhere). */
function rng32(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSim(seed = 1) {
  const rand = rng32(seed);
  const jitter = base => Math.max(0, Math.round(base * (0.85 + rand() * 0.3)));
  const jittered = stock => Object.fromEntries(Object.entries(stock).map(([g, q]) => [g, jitter(q)]));
  return {
    seed: seed >>> 0,
    day: 0,
    stations: STATION_DEFS.map(d => ({
      id: d.id,
      name: d.name,
      produces: { ...d.produces },
      consumes: { ...d.consumes },
      market: createMarket(jittered(d.stock))
    })),
    log: []
  };
}

const stationById = (sim, id) => sim.stations.find(s => s.id === id);

function pushLog(sim, entry) {
  sim.log.push({ day: sim.day, ...entry });
  if (sim.log.length > MAX_LOG) sim.log.splice(0, sim.log.length - MAX_LOG);
}

/** One production pass: stations consume inputs, then emit outputs. */
function produce(sim) {
  for (const st of sim.stations) {
    const batches = Math.min(...Object.entries(st.consumes).map(([g, rate]) => Math.floor(stockOf(st.market, G(g)) / rate)), Infinity);
    const run = st.consumes && Object.keys(st.consumes).length ? Math.min(batches, 2) : 1;
    if (run <= 0) {
      pushLog(sim, { kind: 'stalled', station: st.id });
      continue;
    }
    for (const [g, rate] of Object.entries(st.consumes)) st.market.stocks[G(g)] -= rate * run;
    for (const [g, rate] of Object.entries(st.produces)) st.market.stocks[G(g)] = (st.market.stocks[G(g)] || 0) + rate * run;
  }
}

/**
 * One trade pass: for each good, the most overstocked station sells to the
 * most understocked one (up to TRADER_CAPACITY). Deterministic tie-breaks.
 */
function trade(sim) {
  const goods = new Set();
  for (const st of sim.stations) for (const k of Object.keys(st.market.stocks)) goods.add(k);
  for (const good of [...goods].sort()) {
    const ranked = sim.stations
      .map(s => ({ s, stock: stockOf(s.market, good) }))
      .sort((a, b) => b.stock - a.stock || (a.s.id < b.s.id ? -1 : 1));
    const top = ranked[0],
      low = ranked[ranked.length - 1];
    if (!top || !low || top.s === low.s || top.stock - low.stock < 8) continue;
    const qty = Math.min(TRADER_CAPACITY, Math.floor((top.stock - low.stock) / 2));
    if (qty <= 0) continue;
    top.s.market.stocks[good] -= qty;
    low.s.market.stocks[good] = (low.s.market.stocks[good] || 0) + qty;
    pushLog(sim, { kind: 'trade', good, qty, from: top.s.id, to: low.s.id });
  }
}

/** Advance the economy by dtDays (fractional allowed). */
export function tickSim(sim, dtDays = 1) {
  const steps = Math.max(1, Math.round(dtDays));
  for (let i = 0; i < steps; i++) {
    sim.day += 1;
    produce(sim);
    trade(sim);
  }
  return sim.day;
}

/** HITO 8 slice 1: clearing a raider camp relieves the Post.
 * Raiders were bleeding Sora's Post dry: restock it and log the relief so the
 * living market visibly reacts to combat contracts. Persists via summarizeSim.
 * @returns {{ration: number, ore: number}} what was restocked. */
export function clearRaiders(sim, { ration = 4, ore = 2 } = {}) {
  const post = stationById(sim, 'post');
  if (post) {
    post.market.stocks[G('RATION')] = (post.market.stocks[G('RATION')] || 0) + ration;
    post.market.stocks[G('ORE')] = (post.market.stocks[G('ORE')] || 0) + ore;
  }
  pushLog(sim, { kind: 'raid-cleared', station: 'post', ration, ore });
  return { ration, ore };
}

/** Plain snapshot for saves (markets serialize as stock maps). */
export function summarizeSim(sim) {
  return {
    seed: sim.seed,
    day: sim.day,
    stations: sim.stations.map(s => ({
      id: s.id,
      name: s.name,
      produces: s.produces,
      consumes: s.consumes,
      stocks: { ...s.market.stocks }
    })),
    log: sim.log.slice(-20)
  };
}

export function restoreSim(data) {
  const sim = createSim(data?.seed ?? 1);
  sim.day = data?.day || 0;
  for (const s of data?.stations || []) {
    const st = stationById(sim, s.id);
    if (st) st.market = createMarket(s.stocks || {});
  }
  sim.log = (data?.log || []).slice(-MAX_LOG);
  return sim;
}
