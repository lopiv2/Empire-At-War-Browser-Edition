// HITO 4 - RPG core: player, inventory, reputation, properties, saves.
// Pure modules, fully exercised in Node (injected store, no DOM).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const { createPlayer, gainXp, damage, heal, spendEnergy, restoreEnergy, addCredits, spendCredits, summarize, xpForLevel, MAX_LEVEL } =
  await mod('js/rpg/rpg-core/player.js');

// --- player ---
{
  const p = createPlayer({ name: 'Test Pilot', credits: 50 });
  assert.equal(p.level, 1);
  assert.equal(p.credits, 50);
  assert.equal(xpForLevel(1), 1000);
  assert.equal(gainXp(p, 500), 0);
  assert.equal(gainXp(p, 500), 1, 'level up at threshold');
  assert.equal(p.level, 2);
  assert.equal(p.xp, 0);
  assert.equal(p.maxHealth, 110, 'level raises vitals');
  assert.equal(damage(p, 30), 80);
  assert.equal(damage(p, 999), 0);
  assert.equal(heal(p, 25), 25);
  assert.ok(!spendEnergy(p, 999), 'no partial energy spend');
  assert.ok(spendEnergy(p, 10));
  assert.equal(restoreEnergy(p, 5), 100);
  assert.ok(!spendCredits(p, 999), 'no partial credit spend');
  assert.ok(spendCredits(p, 20));
  assert.equal(addCredits(p, 5), 35);
  const s = summarize(p);
  assert.deepEqual(Object.keys(s).sort(), ['credits', 'energy', 'health', 'level', 'maxEnergy', 'maxHealth', 'name', 'xp', 'xpNext']);
  const top = createPlayer({});
  top.level = MAX_LEVEL;
  assert.equal(gainXp(top, 1e9), 0, 'cap respected');
}

// --- inventory + barter ---
const inv = await mod('js/rpg/rpg-core/inventory.js');
const { clearRpgTypes } = await mod('js/rpg/registry.js');
{
  clearRpgTypes();
  assert.throws(() => inv.registerItemType('X', {}), /label/);
  inv.registerDemoGoods();
  inv.registerDemoGoods(); // idempotent
  const bag = inv.createInventory();
  assert.equal(inv.add(bag, 'RPG_ITEM_ORE', 3), 3);
  assert.equal(inv.count(bag, 'rpg_item_ore'), 3, 'case-insensitive');
  assert.ok(!inv.remove(bag, 'RPG_ITEM_ORE', 5), 'short removal fails clean');
  assert.ok(inv.remove(bag, 'RPG_ITEM_ORE', 2));
  assert.throws(() => inv.add(bag, 'RPG_ITEM_NOPE', 1), /unknown item/);
  const rows = inv.list(bag);
  assert.equal(rows[0].label, 'Raw ore');
  // barter with a finite merchant stock
  const p = createPlayer({ credits: 100 });
  const stock = { RPG_ITEM_RATION: 2 };
  const bought = inv.tradeBuy(p, bag, spendCredits, stock, 'RPG_ITEM_RATION', 2, 30);
  assert.ok(bought.ok && bought.total === 60, 'buy 2 rations');
  assert.equal(stock.RPG_ITEM_RATION, 0);
  assert.deepEqual(inv.tradeBuy(p, bag, spendCredits, stock, 'RPG_ITEM_RATION', 1, 30), { ok: false, reason: 'merchant out of stock' });
  const sold = inv.tradeSell(p, bag, addCredits, 'RPG_ITEM_ORE', 1, 25);
  assert.ok(sold.ok && sold.total === 25);
  assert.equal(p.credits, 100 - 60 + 25);
  assert.deepEqual(inv.tradeSell(p, bag, addCredits, 'RPG_ITEM_ORE', 9, 25), { ok: false, reason: 'not enough goods' });
  clearRpgTypes();
}

// --- reputation ---
const rep = await mod('js/rpg/rpg-core/reputation.js');
{
  const r = rep.createReputations();
  assert.equal(rep.scoreOf(r, 'settlers'), 0);
  assert.equal(rep.adjust(r, 'Settlers', 30), 30);
  assert.equal(rep.adjust(r, 'SETTLERS', 500), 100, 'clamped');
  assert.equal(rep.standingLabel(100), 'allied');
  assert.equal(rep.standingLabel(-51), 'hostile');
  assert.equal(rep.standingLabel(0), 'neutral');
  const mood = await rep.factionMood('Empire', 'Rebel');
  assert.ok(['at-war', 'treaty', 'neutral', 'unknown'].includes(mood.label), 'honest live mood');
  assert.equal(rep.summarize(r)[0].standing, 'allied');
}

// --- properties ---
const deeds = await mod('js/rpg/rpg-core/properties.js');
{
  const ds = deeds.createDeeds();
  assert.throws(() => deeds.grant(ds, { kind: 'moon', type: 'X' }), /bad deed kind/);
  const d = deeds.grant(ds, { kind: 'ship', type: 'RPG_SHIP_SKIF', where: 'Tatooine' });
  assert.ok(d.id && d.acquired);
  deeds.grant(ds, { kind: 'installation', type: 'RPG_MINE_1' });
  assert.equal(deeds.listByKind(ds, 'ship').length, 1);
  assert.ok(deeds.revoke(ds, d.id));
  assert.ok(!deeds.revoke(ds, d.id), 'double revoke fails');
}

// --- persistence (injected store: no browser needed) ---
const persist = await mod('js/rpg/rpg-core/persist.js');
{
  const backing = new Map();
  const store = {
    get: k => (backing.has(k) ? backing.get(k) : null),
    set: (k, v) => void backing.set(k, v),
    keys: () => [...backing.keys()]
  };
  const state = {
    seed: 7,
    biome: 'arid',
    player: createPlayer({}),
    inventory: inv.createInventory(),
    reputations: rep.createReputations(),
    properties: deeds.createDeeds(),
    collected: ['pickup-1']
  };
  assert.deepEqual(persist.loadRpg('explore', store), { ok: false, reason: 'empty slot' });
  const saved = persist.saveRpg('explore', state, store);
  assert.ok(saved.ok && saved.bytes > 0);
  const back = persist.loadRpg('explore', store);
  assert.ok(back.ok && back.state.seed === 7 && back.state.collected[0] === 'pickup-1', 'round trip');
  assert.deepEqual(
    persist.listRpgSlots(store),
    ['swr-rpg-save:explore'].map(k => k.replace('swr-rpg-save:', ''))
  );
  assert.equal(persist.validateRpgSave({ version: 999 }).ok, false);
  backing.set('swr-rpg-save:bad', '{nope');
  assert.equal(persist.loadRpg('bad', store).reason, 'corrupt save');
}

// --- world.js explore wiring (static: browser-only scene code) ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of [
    'buildCast',
    'findTarget',
    'openDialog',
    'collectPickup',
    'useRation',
    'persistNow',
    'restoreSave',
    'registerDemoGoods',
    'saveRpg',
    'loadRpg',
    'RPG_ITEM_ORE',
    'RPG_ITEM_RATION',
    "'KeyE'",
    'HOLD_TIME',
    'swr-hold',
    'holdArmed',
    'rpg-hold-label',
    'talk to ${',
    'rpgHud',
    'rpgToast',
    'rpgInv',
    'rpgDialog',
    "'KeyI'",
    'renderInv',
    'openInv',
    'project(camera)',
    'updateMatrixWorld',
    'rpgVitals',
    'xpForLevel',
    'SKY_YAW_RATE',
    'DAY_LENGTH',
    'driftOf',
    'overrideMaterial',
    'DepthTexture',
    'SHADOW_HALF',
    'renderShadowMap'
  ])
    assert.ok(src.includes(token), `world.js wires RPG interaction (${token})`);
  assert.ok(src.includes('swr-hold'), 'world.js keeps the hold-to-confirm ring');
  // RPG visual spec: page loads rpg.css, panels live under the #rpgHud scope.
  const html = read('rpg.html');
  assert.ok(html.includes('rpg.css'), 'rpg.html loads the RPG stylesheet');
}

console.log('ok test-rpg-hito4.mjs');
