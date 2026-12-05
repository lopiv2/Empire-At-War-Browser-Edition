// HITO 5 - dynamic economy: goods, living prices, production, traders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const noCoreStatics = (name, src) => {
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(
    statics.every(s => !s.includes('game/') && s.startsWith('.')),
    `${name} stays dependency-free: ` + statics.join(',')
  );
};

// --- goods ---
{
  const src = read('js/rpg/economy/goods.js');
  noCoreStatics('goods.js', src);
  const goods = await mod('js/rpg/economy/goods.js');
  const { clearRpgTypes } = await mod('js/rpg/registry.js');
  clearRpgTypes();
  goods.registerEconomyGoods();
  goods.registerEconomyGoods(); // idempotent
  assert.equal(goods.basePrice('ORE'), 25);
  assert.equal(goods.basePrice('RPG_ITEM_ORE'), 25, 'prefixed names work too');
  assert.equal(goods.basePrice('TECH'), 220);
  assert.equal(goods.basePrice('NOPE'), null);
  clearRpgTypes();
}

// --- market pricing curve ---
const { createInventory, createPlayer, addCredits, spendCredits } = await (async () => {
  const p = await mod('js/rpg/rpg-core/player.js');
  const i = await mod('js/rpg/rpg-core/inventory.js');
  const { clearRpgTypes } = await mod('js/rpg/registry.js');
  clearRpgTypes();
  (await mod('js/rpg/economy/goods.js')).registerEconomyGoods();
  return { createInventory: i.createInventory, createPlayer: p.createPlayer, addCredits: p.addCredits, spendCredits: p.spendCredits };
})();
const market = await mod('js/rpg/economy/market.js');
{
  const src = read('js/rpg/economy/market.js');
  noCoreStatics('market.js', src);
  const empty = market.createMarket({});
  assert.ok(market.unitPrice(empty, 'ORE', 25) > 25 * 3, 'empty shelves cost premium');
  const glut = market.createMarket({ ORE: 200 });
  assert.ok(market.unitPrice(glut, 'ORE', 25) < 25, 'glut discounts');
  const normal = market.createMarket({ ORE: 20 });
  assert.equal(market.unitPrice(normal, 'ORE', 25), 25, 'target stock pays base');
  assert.equal(market.unitPrice(normal, 'ORE', 25, undefined, { distance: 1 }), 28.75, 'distance surcharge');
  assert.equal(market.unitPrice(normal, 'ORE', 25, undefined, { conflict: 1 }), 50, 'blockade doubles');

  // buy/sell move stock and credits both ways
  const m = market.createMarket({ ORE: 10, RATION: 2 });
  const bag = createInventory();
  const player = createPlayer({ credits: 1000 });
  const bought = market.marketBuy(m, bag, player, spendCredits, 'RATION', 2, 30);
  assert.ok(bought.ok && bought.total > 0, 'buy works');
  assert.equal(market.stockOf(m, 'RATION'), 0);
  assert.equal(player.credits < 1000, true, 'credits left the wallet');
  const sold = market.marketSell(m, bag, player, addCredits, 'RATION', 1, 30);
  assert.ok(sold.ok, 'sell works');
  assert.equal(market.stockOf(m, 'RATION'), 1, 'sold goods restock the shelf');
  assert.deepEqual(market.marketBuy(m, bag, player, spendCredits, 'RATION', 5, 30), { ok: false, reason: 'out of stock' });
  const poor = createPlayer({ credits: 0 });
  assert.deepEqual(market.marketBuy(m, bag, poor, spendCredits, 'RATION', 1, 30), { ok: false, reason: 'not enough credits' });
  const snap = market.summarizeMarket(m);
  assert.deepEqual(market.restoreMarket(snap).stocks, m.stocks, 'market round-trips');
}

// --- simulation: production, trade, determinism ---
const sim = await mod('js/rpg/economy/simulation.js');
{
  const src = read('js/rpg/economy/simulation.js');
  noCoreStatics('simulation.js', src);
  const a = sim.createSim(7);
  const b = sim.createSim(7);
  sim.tickSim(a, 10);
  sim.tickSim(b, 10);
  assert.deepEqual(sim.summarizeSim(a), sim.summarizeSim(b), 'same seed + ticks => same universe');
  const c = sim.createSim(8);
  sim.tickSim(c, 10);
  assert.notDeepEqual(sim.summarizeSim(a).stations, sim.summarizeSim(c).stations, 'different seeds diverge');

  // production consumes inputs and emits outputs (totals: trade only moves goods)
  const s0 = sim.createSim(1);
  const total = g => s0.stations.reduce((a, s) => a + (s.market.stocks['RPG_ITEM_' + g] || 0), 0);
  const oreBefore = total('ORE'),
    fuelBefore = total('FUEL');
  sim.tickSim(s0, 1);
  assert.ok(total('ORE') < oreBefore, 'refining burns ore');
  assert.ok(total('FUEL') > fuelBefore, 'refining makes fuel');

  // starvation stalls instead of going negative
  const s1 = sim.createSim(1);
  const yard = s1.stations.find(s => s.id === 'yard');
  yard.market.stocks['RPG_ITEM_SCRAP'] = 0;
  sim.tickSim(s1, 3);
  assert.ok(yard.market.stocks['RPG_ITEM_SCRAP'] >= 0, 'no negative stocks');
  assert.ok(
    s1.log.some(e => e.kind === 'stalled'),
    'stalls are logged'
  );

  // traders move surplus to deficit over time
  const s2 = sim.createSim(1);
  const spread = () => {
    const vals = s2.stations.map(s => s.market.stocks['RPG_ITEM_ORE'] || 0);
    return Math.max(...vals) - Math.min(...vals);
  };
  const before = spread();
  sim.tickSim(s2, 12);
  assert.ok(spread() <= before, `trade narrows ore spread (${before} -> ${spread()})`);
  assert.ok(
    s2.log.some(e => e.kind === 'trade'),
    'trades are logged'
  );

  // saves round-trip
  const snap = sim.summarizeSim(s2);
  const back = sim.restoreSim(JSON.parse(JSON.stringify(snap)));
  assert.deepEqual(sim.summarizeSim(back).stations, snap.stations, 'sim round-trips');
  assert.equal(back.day, snap.day);
}

// --- world.js hooks the living market (trader = sim station) ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['postMarket', 'tickSim', 'summarizeSim', 'restoreSim', 'SIM_DAY_SECONDS', 'unitPrice', 'marketBuy', 'marketSell'])
    assert.ok(src.includes(token), `world.js trades on the sim market (${token})`);
}

console.log('ok test-rpg-hito5.mjs');
