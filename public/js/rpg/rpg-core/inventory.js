// HITO 4 - inventory of RPG_ITEM_* goods plus a manual barter helper.
//
// Item types live in the shared registry (registry.js) under RPG_ITEM_ so
// they can never collide with the original game's db types. Merchant
// stocks are finite counts; the HITO 5 market will replace fixed prices.
import { registerRpgType, getRpgType } from '../registry.js';

export const ITEM_PREFIX = 'RPG_ITEM_';

export function registerItemType(name, { label, price = 0, stack = 99 } = {}) {
  if (!label) throw new Error(`item ${name} needs a label`);
  return registerRpgType(ITEM_PREFIX + name, { label, price: Math.max(0, price), stack: Math.max(1, stack) });
}

export const itemDef = name => getRpgType(ITEM_PREFIX + name) || getRpgType(name);

/** Demo goods every explore session registers (idempotent). */
export function registerDemoGoods() {
  registerItemType('ORE', { label: 'Raw ore', price: 25 });
  registerItemType('SCRAP', { label: 'Salvage scrap', price: 15 });
  registerItemType('RATION', { label: 'Field ration (+40 HP)', price: 30 });
}

export function createInventory() {
  return { items: {} };
}

export function count(inv, type) {
  return inv.items[type.toUpperCase()] || 0;
}

export function add(inv, type, n = 1) {
  const key = type.toUpperCase();
  if (!itemDef(key)) throw new Error(`unknown item ${type}`);
  const qty = Math.floor(n);
  if (qty <= 0) throw new Error(`bad quantity ${n}`);
  inv.items[key] = (inv.items[key] || 0) + qty;
  return inv.items[key];
}

/** Removes up to n; returns false (nothing removed) when short. */
export function remove(inv, type, n = 1) {
  const key = type.toUpperCase();
  const qty = Math.floor(n);
  if (qty <= 0) throw new Error(`bad quantity ${n}`);
  if ((inv.items[key] || 0) < qty) return false;
  inv.items[key] -= qty;
  if (!inv.items[key]) delete inv.items[key];
  return true;
}

export const list = inv =>
  Object.entries(inv.items).map(([type, qty]) => {
    const def = itemDef(type);
    return { type, label: def?.def.label || type, qty, price: def?.def.price ?? 0 };
  });

/** Player sells n items: goods leave, credits arrive. */
export function tradeSell(player, inv, addCredits, type, n, unitPrice) {
  if (!remove(inv, type, n)) return { ok: false, reason: 'not enough goods' };
  addCredits(player, Math.floor(n) * unitPrice);
  return { ok: true, total: Math.floor(n) * unitPrice };
}

/**
 * Player buys n items from a finite merchant stock.
 * stock is a plain {TYPE: count} map, decremented on success.
 */
export function tradeBuy(player, inv, spendCredits, stock, type, n, unitPrice) {
  const key = type.toUpperCase();
  const qty = Math.floor(n);
  if (qty <= 0) return { ok: false, reason: 'bad quantity' };
  if ((stock[key] || 0) < qty) return { ok: false, reason: 'merchant out of stock' };
  const cost = qty * unitPrice;
  if (!spendCredits(player, cost)) return { ok: false, reason: 'not enough credits' };
  stock[key] -= qty;
  add(inv, key, qty);
  return { ok: true, total: cost };
}
