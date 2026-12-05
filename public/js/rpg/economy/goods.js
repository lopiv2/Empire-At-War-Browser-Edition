// HITO 5 - trade goods catalog.
//
// Extends the RPG item registry with economy goods. Base prices are demo
// tuning (HITO 5); live prices come from market.js stock levels.
// Idempotent: safe to call on every boot.
import { registerRpgType, getRpgType } from '../registry.js';
import { ITEM_PREFIX } from '../rpg-core/inventory.js';

export const ECONOMY_GOODS = [
  { name: 'ORE', label: 'Raw ore', base: 25 },
  { name: 'SCRAP', label: 'Salvage scrap', base: 15 },
  { name: 'RATION', label: 'Field ration (+40 HP)', base: 30 },
  { name: 'FOOD', label: 'Staple food', base: 12 },
  { name: 'FUEL', label: 'Refined fuel', base: 40 },
  { name: 'PARTS', label: 'Machine parts', base: 90 },
  { name: 'TECH', label: 'High-tech components', base: 220 }
];

export function registerEconomyGoods() {
  for (const g of ECONOMY_GOODS) registerRpgType(ITEM_PREFIX + g.name, { label: g.label, price: g.base, stack: 99 });
}

export const basePrice = name => getRpgType(ITEM_PREFIX + String(name).replace(/^RPG_ITEM_/, ''))?.def.price ?? null;
