// HITO 5 - station markets with living prices.
//
// One market = one station's books: stock per good, prices derived from
// scarcity. price(stock) = base * (T+8)/(stock+8), clamped: empty shelves
// cost ~3.5x, gluts drop to ~0.4x. Distance/conflict surcharges apply on top
// via the modifiers argument (used by trade routes in HITO 6).
// Pure, deterministic, unit-testable.
import { ITEM_PREFIX, add as invAdd, remove as invRemove } from '../rpg-core/inventory.js';

export const TARGET_STOCK = 20;
export const MIN_MULT = 0.4;
export const MAX_MULT = 4;

const key = type =>
  String(type)
    .toUpperCase()
    .replace(/^(RPG_ITEM_)?/, 'RPG_ITEM_');

export function createMarket(initial = {}) {
  const stocks = {};
  for (const [type, qty] of Object.entries(initial)) stocks[key(type)] = Math.max(0, Math.floor(qty));
  return { stocks };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Unit price for `type` given current stock. Base comes from the goods catalog. */
export function unitPrice(market, type, basePrice, target = TARGET_STOCK, mods = {}) {
  if (!Number.isFinite(basePrice) || basePrice < 0) throw new Error(`bad base price for ${type}`);
  const stock = market.stocks[key(type)] || 0;
  let mult = (target + 8) / (stock + 8);
  mult = clamp(mult, MIN_MULT, MAX_MULT);
  if (mods.distance) mult *= 1 + Math.min(2, mods.distance) * 0.15;
  if (mods.conflict) mult *= 1 + Math.min(1, mods.conflict);
  return Math.max(1, Math.round(basePrice * mult * 100) / 100);
}

export function stockOf(market, type) {
  return market.stocks[key(type)] || 0;
}

/** Player buys n from the market: credits leave, goods + stock arrive. */
export function marketBuy(market, bag, player, spendCredits, type, n, basePrice, mods) {
  const k = key(type);
  const qty = Math.floor(n);
  if (qty <= 0) return { ok: false, reason: 'bad quantity' };
  if (stockOf(market, k) < qty) return { ok: false, reason: 'out of stock' };
  const unit = unitPrice(market, k, basePrice, TARGET_STOCK, mods);
  const total = Math.round(unit * qty * 100) / 100;
  if (!spendCredits(player, Math.ceil(total))) return { ok: false, reason: 'not enough credits' };
  market.stocks[k] -= qty;
  invAdd(bag, k, qty);
  return { ok: true, total, unit };
}

/** Player sells n to the market: goods leave, credits + stock arrive. */
export function marketSell(market, bag, player, addCredits, type, n, basePrice, mods) {
  const k = key(type);
  const qty = Math.floor(n);
  if (qty <= 0) return { ok: false, reason: 'bad quantity' };
  const unit = unitPrice(market, k, basePrice, TARGET_STOCK, mods);
  if (!invRemove(bag, k, qty)) return { ok: false, reason: 'not enough goods' };
  const total = Math.round(unit * qty * 100) / 100;
  addCredits(player, total);
  market.stocks[k] = stockOf(market, k) + qty;
  return { ok: true, total, unit };
}

/** Plain snapshot for saves. */
export const summarizeMarket = market => ({ stocks: { ...market.stocks } });
export const restoreMarket = data => createMarket(data?.stocks || {});
