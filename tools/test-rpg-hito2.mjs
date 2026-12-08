// HITO 2 - procedural terrain: determinism, engine compatibility, sanity.
// Runs in Node (gen.js is dependency-free on purpose).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

// --- gen.js must stay dependency-free (Node, Workers, browser) ---
{
  const src = read('js/rpg/planet-explore/gen.js');
  assert.ok(!/^\s*import\s/m.test(src), 'gen.js must have zero static imports');
  assert.ok(!src.includes('Math.random'), 'no Math.random: seeded determinism only');
}

const gen = await mod('js/rpg/planet-explore/gen.js');
assert.deepEqual(gen.SUPPORTED_BIOMES, ['arid', 'snow', 'forest', 'grass', 'volcanic', 'swamp', 'urban']);
assert.equal(gen.CELL, 20, 'CELL matches terrain.js');
assert.equal(gen.MAX_SIZE, 128);

// Relief budgets per biome (world units; must stay finite and sane).
const BUDGET = {
  arid: [-60, 60],
  snow: [-110, 220],
  forest: [-110, 170],
  grass: [-80, 115],
  volcanic: [-170, 300],
  swamp: [-45, 75],
  urban: [-35, 55]
};

for (const biome of gen.SUPPORTED_BIOMES) {
  // --- determinism: same seed => identical output ---
  const a = gen.makePlanetTerrain(1234, { n: 32, biome });
  const b = gen.makePlanetTerrain(1234, { n: 32, biome });
  assert.deepEqual([...a.heights], [...b.heights], `${biome}: heights deterministic`);
  assert.deepEqual([...a.layerIndex], [...b.layerIndex], `${biome}: layers deterministic`);

  // --- different seeds differ ---
  const c = gen.makePlanetTerrain(999, { n: 32, biome });
  assert.ok(
    [...a.heights].some((h, i) => h !== c.heights[i]),
    `${biome}: seeds differ`
  );

  // --- engine-compatible shape (mirrors parseTerrain output) ---
  for (const k of ['size', 'width', 'depth', 'heights', 'layerIndex', 'shade', 'layers', 'water', 'clouds', 'passability'])
    assert.ok(k in a, `${biome}: terrain has .${k}`);
  assert.equal(a.size, 32);
  assert.equal(a.heights.length, 1024);
  assert.equal(a.layerIndex.length, 1024);
  assert.equal(a.shade.length, 1024);
  assert.equal(a.passability.length, 1024);

  // --- finite heights within biome relief budget ---
  let min = Infinity,
    max = -Infinity;
  for (const h of a.heights) {
    assert.ok(Number.isFinite(h), `${biome}: finite height`);
    if (h < min) min = h;
    if (h > max) max = h;
  }
  const [lo, hi] = BUDGET[biome];
  assert.ok(max <= hi && min >= lo, `${biome} relief in budget (got ${min}..${max})`);

  if (biome === 'arid' || biome === 'snow') {
    // --- baked biomes: valid indices, real textures, shader-safe params ---
    const kinds = new Set();
    for (const i of a.layerIndex) {
      assert.ok(i < a.layers.length, `${biome}: layerIndex in range`);
      const L = a.layers[i];
      assert.ok(L.texture && L.texture.length > 3, `${biome}: layer has a real texture`);
      assert.ok(Number.isFinite(L.tile) && L.tile > 0, `${biome}: sane tile`);
      assert.ok(Number.isInteger(L.kind) && L.kind >= 0 && L.kind <= 16, `${biome}: sane kind`);
      kinds.add(i);
    }
    assert.ok(kinds.size >= 3, `${biome}: at least 3 layers are actually used (got ${kinds.size})`);

    // --- water/clouds shape mirrors authored maps ---
    assert.ok(typeof a.water.mode === 'number' && typeof a.water.level === 'number', `${biome}: water shape`);
    assert.ok(a.clouds.texture.endsWith('.tga'), `${biome}: clouds texture`);
  } else {
    // --- runtime biomes: role codes, no baked tables (resolved from a map) ---
    assert.deepEqual(a.roles, gen.ROLES[biome], `${biome}: roles listed in order`);
    assert.equal(a.layers, null, `${biome}: layers resolve at runtime, not baked`);
    assert.equal(a.water, null, `${biome}: water resolves at runtime, not baked`);
    assert.equal(a.clouds, null, `${biome}: clouds resolve at runtime, not baked`);
    for (const i of a.layerIndex) assert.ok(i >= 0 && i < a.roles.length, `${biome}: role code in range`);
    assert.ok(new Set(a.layerIndex).size >= 2, `${biome}: at least 2 roles are actually used`);
  }

  // --- shade default matches engine behavior (flat 254) ---
  assert.ok(
    [...a.shade].every(s => s === 254),
    `${biome}: flat shade`
  );

  // --- passability: only CLEAR(0)/IMPASSABLE(256), and flagged cells are steep ---
  const seen = new Set(a.passability);
  assert.ok(
    [...seen].every(v => v === 0 || v === 256),
    `${biome}: passability domain`
  );
  const at = (x, y) => a.heights[Math.min(31, Math.max(0, y)) * 32 + Math.min(31, Math.max(0, x))];
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const i = y * 32 + x;
      const step = Math.max(Math.abs(at(x + 1, y) - at(x - 1, y)) / 2, Math.abs(at(x, y + 1) - at(x, y - 1)) / 2);
      if (a.passability[i] === 256) assert.ok(step > 34 - 1e-6, `${biome}: blocked cells are steep`);
    }
}

// --- input validation (fail fast, no fake terrain) ---
assert.throws(() => gen.makePlanetTerrain(1, { n: 8 }), /n must be/);
assert.throws(() => gen.makePlanetTerrain(1, { n: 256 }), /n must be/);
assert.throws(() => gen.makePlanetTerrain(1, { biome: 'lava' }), /unknown biome/);

// --- move.js: shooter-compatible strafe, unit-tested in Node ---
{
  const src = read('js/rpg/planet-explore/move.js');
  assert.ok(!/^\s*import\s/m.test(src), 'move.js must have zero static imports');
  const { stepPlane } = await mod('js/rpg/planet-explore/move.js');
  // Facing +X: W advances on +X, D strafes toward screen right (-Y in Z-up).
  assert.deepEqual(stepPlane(0, 0, 0, 1, 0, 100, 1), { x: 100, y: 0 });
  const d = stepPlane(0, 0, 0, 0, 1, 100, 1);
  assert.ok(Math.abs(d.x) < 1e-9 && d.y < -99.99, `D goes screen-right (got ${d.x},${d.y})`);
  // Diagonal input is normalized like pilotStep (no sqrt(2) speed boost).
  const diag = stepPlane(0, 0, 0, 1, 1, 100, 1);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 100) < 1e-9, 'diagonal normalized');
}

// --- world.js: engine-backed, lazily loaded ---
{
  const src = read('js/rpg/planet-explore/world.js');
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(!statics.some(s => s.includes('game/')), 'world.js loads the core lazily, never statically');
  assert.ok(src.includes('createExploreWorld'), 'world.js exports createExploreWorld');
  assert.ok(src.includes('buildTerrain'), 'world.js renders through buildTerrain');
  assert.ok(src.includes('heightAt'), 'world.js grounds through heightAt');
  assert.ok(src.includes('surfaceAt'), 'world.js reports surfaceAt');
  assert.ok(src.includes('camera.up.set(0, 0, 1)'), 'world.js levels the horizon for the Z-up world');
  assert.ok(src.includes('rotateX(Math.PI / 2)'), 'world.js stands the avatar capsule onto Z');
  // Every relative dynamic import must resolve to a real file (regression:
  // '../game/…' from planet-explore/ used to 404 as js/rpg/game/…).
  const dir = path.join(pub, 'js/rpg/planet-explore');
  for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const target = path.normalize(path.join(dir, m[1]));
    assert.ok(fs.existsSync(target), `world.js dynamic import resolves: ${m[1]} -> ${path.relative(pub, target)}`);
  }
}

// --- rpg.html explore wiring ---
{
  const html = read('rpg.html');
  assert.ok(html.includes('"three":'), 'rpg.html maps three for the explore scene');
  assert.ok(html.includes("q.has('planet')"), 'rpg.html boots explore mode on ?planet=');
  assert.ok(html.includes('createExploreWorld'), 'rpg.html starts the explore world');
  assert.ok(html.includes('rpg.html?planet=7&biome=arid'), 'rpg.html links the arid walk demo');
  assert.ok(html.includes('rpg.html?planet=7&biome=snow'), 'rpg.html links the snow walk demo');
}

console.log('ok test-rpg-hito2.mjs');
