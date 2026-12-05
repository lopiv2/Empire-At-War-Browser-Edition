// HITO-0 debug tools: static checks (no browser needed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const api = read('js/rpg/debug-api.js');
for (const fn of [
  'inspectGameState',
  'inspectScene',
  'inspectPlanet',
  'inspectTerrain',
  'inspectShip',
  'inspectFaction',
  'inspectEconomy',
  'spawnShip',
  'spawnNPC',
  'teleportPlayer',
  'setPlanetOwner',
  'generateMission',
  'advanceSimulation',
  'inspectPerformance',
  'captureScreenshot'
])
  assert.ok(new RegExp(`export\\s+(async\\s+)?function\\s+${fn}|export\\s+const\\s+SWRDebug`).test(api), 'debug-api exports ' + fn);
assert.ok(api.includes('globalThis.game'), 'reads live game, no parallel state');
assert.ok(api.includes('ok: false'), 'honest failures instead of fake data');
// no static core imports (only lazy import()) to keep index.html light and avoid cycles
const statics = [...api.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
assert.deepEqual(
  statics.filter(s => s.includes('game/')),
  [],
  'debug-api must not statically import game/ (use dynamic import()): ' + statics.join(',')
);

const panel = read('js/rpg/debug-panel.js');
assert.ok(panel.includes('swr-debug'), 'panel mounts #swr-debug');
assert.ok(panel.includes('F9'), 'panel documents F9 toggle');
assert.ok(panel.includes("has('05')") || panel.includes('05'), 'panel accepts ?05 alias');
for (const link of [
  'viewer.html?model=EV_STARDESTROYER.ALO',
  'play.html?autostart&faction=Empire&enemy=Rebel&map=KUAT',
  'play.html?mode=land',
  'play.html?benchmark=100',
  'rpg.html?planet=7&biome=arid',
  'rpg.html?planet=7&biome=snow',
  'rpg.html?planet=7&biome=arid&n=512',
  'rpg.html?planet=7&biome=snow&n=512',
  'rpg.html?galaxy=1'
])
  assert.ok(panel.includes(link), 'panel links to ' + link);

for (const html of ['play.html', 'index.html']) assert.ok(read(html).includes('js/rpg/debug-panel.js'), html + ' loads the debug panel');

const index = read('index.html');
assert.ok(index.includes('id="debugLinks"'), 'index has debug links section');
for (const link of [
  'viewer.html?model=EV_STARDESTROYER.ALO',
  'play.html?autostart&faction=Empire&enemy=Rebel&map=KUAT',
  'play.html?mode=land',
  'play.html?benchmark=100',
  'rpg.html?probe',
  'rpg.html?planet=7&biome=arid',
  'rpg.html?planet=7&biome=snow',
  'rpg.html?planet=7&biome=arid&n=512',
  'rpg.html?planet=7&biome=snow&n=512',
  'rpg.html?galaxy=1'
])
  assert.ok(index.includes(link), 'index links to ' + link);

console.log('ok test-rpg-debug.mjs');
