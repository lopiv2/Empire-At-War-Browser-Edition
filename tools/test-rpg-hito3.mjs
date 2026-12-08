// HITO 3 - streaming: selection, LOD, slicing, geometry, scatter, worker.
// Pure logic runs in Node (all modules stay dependency-free).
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
    statics.every(s => !s.includes('game/') && !s.includes('three') && s.startsWith('.')),
    `${name} stays dependency-free: ` + statics.join(',')
  );
};

// --- lod.js ---
{
  const src = read('js/rpg/planet-explore/lod.js');
  noCoreStatics('lod.js', src);
  const lod = await mod('js/rpg/planet-explore/lod.js');
  assert.equal(lod.lodForDistance(0), 0);
  assert.equal(lod.lodForDistance(1), 0);
  assert.equal(lod.lodForDistance(2), 1);
  assert.equal(lod.lodForDistance(99), 1);
  assert.equal(lod.stepForLod(0), 1);
  assert.equal(lod.stepForLod(1), 2);
}

// --- gen.js: big fields for streaming ---
const gen = await mod('js/rpg/planet-explore/gen.js');
{
  assert.equal(gen.FIELD_MAX, 1024);
  assert.throws(() => gen.generateField(1, 8, 'arid'), /n must be/);
  assert.throws(() => gen.generateField(1, 2048, 'arid'), /n must be/);
  // Same seed through both entry points => identical grids.
  const f = gen.generateField(4242, 32, 'snow');
  const t = gen.makePlanetTerrain(4242, { n: 32, biome: 'snow' });
  assert.deepEqual([...f.heights], [...t.heights], 'field/mesh-terrain agree');
  assert.deepEqual([...f.layerIndex], [...t.layerIndex], 'field/mesh-layers agree');
  assert.ok(!('step' in t), 'single-mesh shape keeps parseTerrain fields only');
  assert.ok(f.step.length === 1024, 'field carries slope for scatter');
}

// --- chunks.js ---
const chunks = await mod('js/rpg/planet-explore/chunks.js');
{
  const src = read('js/rpg/planet-explore/chunks.js');
  noCoreStatics('chunks.js', src);
  assert.equal(chunks.CHUNK_CELLS, 32);
  assert.deepEqual(chunks.chunkOf(0, 0), { cx: 0, cy: 0 });
  assert.deepEqual(chunks.chunkOf(639, 639), { cx: 0, cy: 0 }, 'cell 31 stays in chunk 0');
  assert.deepEqual(chunks.chunkOf(640, 640), { cx: 1, cy: 1 }, '640 world units = 32 cells');

  // Full 7x7 set on a big grid, LOD0 core + LOD1 ring, nearest first.
  const all = chunks.selectChunks(5, 5, 99, 3);
  assert.equal(all.length, 49, 'radius 3 loads at most 49 chunks');
  assert.equal(all.filter(c => c.lod === 0).length, 9, '3x3 LOD0 core');
  assert.equal(all.filter(c => c.lod === 1).length, 40, 'LOD1 ring');
  assert.ok(
    all.every((c, i, a) => i === 0 || a[i - 1].dist <= c.dist),
    'nearest first'
  );
  // Clamped at the field corner.
  const corner = chunks.selectChunks(0, 0, 2, 3);
  assert.equal(corner.length, 4, 'corner loads only inside chunks');
  assert.ok(
    corner.every(c => c.cx < 2 && c.cy < 2),
    'clamped to grid'
  );

  // Slicing matches the global field.
  const field = gen.generateField(77, 96, 'arid');
  const s0 = chunks.sliceField(field, 1, 1, 0);
  assert.equal(s0.t.size, 33, 'interior chunk is full size');
  assert.deepEqual([s0.ox, s0.oy], [32, 32]);
  assert.equal(s0.t.heights[0], field.heights[32 * 96 + 32], 'LOD0 samples the same heights');
  assert.equal(s0.t.layerIndex[5 * 33 + 3], field.layerIndex[(32 + 5) * 96 + (32 + 3)], 'LOD0 samples the same layers');
  const s1 = chunks.sliceField(field, 1, 1, 1);
  assert.equal(s1.t.size, 17, 'LOD1 subsamples 2x');
  assert.equal(s1.t.heights[0], field.heights[32 * 96 + 32], 'LOD1 shares the corner sample');
  assert.equal(s1.t.heights[16 * 17 + 16], field.heights[(32 + 32) * 96 + (32 + 32)], 'LOD1 shares the far sample');
  assert.equal(chunks.sliceField(field, 99, 99, 0), null, 'out-of-range slice is null');
  // Edge chunks clamp per axis (rectangular) instead of reading out of bounds...
  const edge = chunks.sliceField(field, 2, 2, 0);
  assert.equal(edge.t.width, 32, 'last column is narrower');
  assert.equal(edge.t.depth, 32, 'last row is narrower');
  assert.equal(edge.t.heights[31 * 32 + 31], field.heights[95 * 96 + 95], '...but still exact');
  // ...and tile with their neighbour: the shared border row is identical.
  // (cx=2 is an edge column, so both chunks are 32 wide here.)
  const above = chunks.sliceField(field, 2, 1, 0);
  assert.equal(above.t.width, 32, 'edge column stays narrow along y');
  assert.equal(above.t.depth, 33, 'non-edge rows stay full size');
  for (let x = 0; x < 32; x++) assert.equal(edge.t.heights[x], above.t.heights[32 * 32 + x], 'border row tiles');

  // Geometry arrays: consistent layout, finite values, skirt drops below ground.
  const slot = new Map([...new Set(s0.t.layerIndex)].map((l, k) => [l, k]));
  const arrays = chunks.chunkArrays(s0, slot);
  const verts = arrays.pos.length / 3;
  assert.equal(verts, arrays.verts);
  assert.equal(arrays.nor.length / 3, verts);
  assert.equal(arrays.lay.length / 4, verts);
  assert.equal(arrays.cor.length / 2, verts);
  assert.equal(arrays.sh.length, verts);
  let minZ = Infinity;
  for (const v of arrays.pos) assert.ok(Number.isFinite(v), 'finite positions');
  for (let i = 2; i < arrays.pos.length; i += 3) if (arrays.pos[i] < minZ) minZ = arrays.pos[i];
  let minH = Infinity;
  for (const h of s0.t.heights) if (h < minH) minH = h;
  assert.ok(minZ < minH, 'skirt curtain drops below the terrain');
  // World-space footprint tiles exactly one chunk window, at every LOD.
  assert.ok(arrays.pos[0] === 32 * 20 && arrays.pos[1] === 32 * 20, 'chunk origin in world units');
  const s1arrays = chunks.chunkArrays(s1, slot);
  let maxX = -Infinity;
  for (let i = 0; i < s1arrays.pos.length; i += 3) if (s1arrays.pos[i] > maxX) maxX = s1arrays.pos[i];
  assert.equal(maxX, (32 + 32) * 20, 'LOD1 spans the full window (no distant holes)');
  let maxX0 = -Infinity;
  for (let i = 0; i < arrays.pos.length; i += 3) if (arrays.pos[i] > maxX0) maxX0 = arrays.pos[i];
  assert.equal(maxX0, maxX, 'LOD0 and LOD1 share the far edge');

  // LRU eviction returns entries for disposal.
  const loaded = new Map([
    ['0,0@0', { root: 'a' }],
    ['9,9@1', { root: 'b' }]
  ]);
  const evicted = chunks.pruneCache(loaded, [{ cx: 0, cy: 0, lod: 0 }]);
  assert.deepEqual(evicted, [['9,9@1', { root: 'b' }]], 'far chunk evicted with its entry');
  assert.deepEqual([...loaded.keys()], ['0,0@0']);
}

// --- scatter.js ---
{
  const src = read('js/rpg/planet-explore/scatter.js');
  noCoreStatics('scatter.js', src);
  const { scatterChunk, SCATTER_BUDGET } = await mod('js/rpg/planet-explore/scatter.js');
  const field = gen.generateField(31337, 96, 'snow');
  const a = scatterChunk(field, 1, 1, 31337, { kinds: [5, 7, 3] });
  const b = scatterChunk(field, 1, 1, 31337, { kinds: [5, 7, 3] });
  assert.deepEqual(a, b, 'scatter is deterministic');
  assert.ok(a.length <= SCATTER_BUDGET, 'budget respected');
  assert.ok(a.length > 0, 'snow chunk 1,1 actually scatters');
  const c = scatterChunk(field, 1, 1, 999, { kinds: [5, 7, 3] });
  assert.ok(JSON.stringify(a) !== JSON.stringify(c), 'different seeds scatter differently');
  for (const p of a) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), 'finite placement');
    assert.ok(p.s >= 6 && p.s <= 28, 'sane scale');
    assert.ok(p.variant >= 0 && p.variant <= 2, 'valid variant');
  }
  // Slope rejection: a cliff field scatters nothing.
  const flat = { ...field, step: new Float32Array(96 * 96).fill(999), layerIndex: new Uint8Array(96 * 96).fill(5) };
  assert.deepEqual(scatterChunk(flat, 0, 0, 1, { kinds: [5] }), [], 'cliffs rejected');
  // Kind filter: snow-only field with rock-only allowlist scatters nothing.
  const snowOnly = { ...field, step: new Float32Array(96 * 96), layerIndex: new Uint8Array(96 * 96).fill(3) };
  assert.deepEqual(scatterChunk(snowOnly, 0, 0, 1, { kinds: [5] }), [], 'wrong kinds rejected');
}
const { scatterProps, PROP_BUDGET } = await mod('js/rpg/planet-explore/scatter.js');

// --- scatterProps: real-model props, deterministic, filtered ---
{
  const forest = gen.makePlanetTerrain(4242, { n: 96, biome: 'forest' });
  const cands = [
    { file: 'T_ENDOR_TREE.ALO', kind: 'tree', scale: 1 },
    { file: 'R_ROCK.ALO', kind: 'rock', scale: 1 },
    { file: 'B_HUT.ALO', kind: 'building', scale: 1 }
  ];
  const allow = { tree: [0, 1], rock: [0, 1, 2], building: [0], prop: [0, 1] };
  const mix = [0.65, 0.2, 0, 0.15];
  const a = scatterProps(forest, forest.roles, cands, allow, 1, 1, 31337, { budget: PROP_BUDGET, mix });
  const b = scatterProps(forest, forest.roles, cands, allow, 1, 1, 31337, { budget: PROP_BUDGET, mix });
  assert.deepEqual(a, b, 'prop scatter is deterministic');
  assert.ok(a.length <= PROP_BUDGET, 'prop budget respected');
  assert.ok(a.length > 0, 'forest chunk 1,1 actually places props');
  for (const p of a) {
    assert.ok(cands.some(c => c.file === p.file), 'props come from the candidate list');
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), 'finite prop placement');
    assert.ok(p.scale > 0.5 && p.scale < 2, 'sane prop scale');
    assert.ok(p.rot >= 0 && p.rot < Math.PI * 2, 'valid prop yaw');
  }
  const counts = {};
  for (const p of a) counts[p.kind] = (counts[p.kind] || 0) + 1;
  assert.ok(!counts.building, 'zero-weight kinds never spawn');
  const noTrees = scatterProps(forest, forest.roles, cands, { ...allow, tree: [] }, 1, 1, 31337, { budget: PROP_BUDGET, mix });
  assert.ok(noTrees.every(p => p.kind !== 'tree'), 'disallowed kinds never spawn');
  // Slope rejection: a cliff field places nothing.
  const cliff = { ...forest, step: new Float32Array(96 * 96).fill(999) };
  assert.deepEqual(scatterProps(cliff, forest.roles, cands, allow, 0, 0, 1, { budget: PROP_BUDGET, mix }), [], 'cliffs rejected');
}

// --- planet-worker.js: same grids off-thread (handler tested directly) ---
{
  const src = read('js/rpg/planet-explore/planet-worker.js');
  const worker = await mod('js/rpg/planet-explore/planet-worker.js');
  assert.equal(typeof worker.handleFieldRequest, 'function');
  const r = await worker.handleFieldRequest({ seed: 4242, n: 32, biome: 'snow' });
  const t = gen.makePlanetTerrain(4242, { n: 32, biome: 'snow' });
  assert.deepEqual([...r.heights], [...t.heights], 'worker grids match sync grids');
  assert.ok(r.heights.buffer instanceof ArrayBuffer, 'transferable buffers');
  assert.ok(src.includes("typeof onmessage !== 'undefined'"), 'browser-only hookup guarded');
}

// --- world.js wiring ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['buildSharedMaterial', 'selectChunks', 'pruneCache', 'scatterChunk', 'planet-worker', 'CHUNK_BUILD_PER_FRAME'])
    assert.ok(src.includes(token), `world.js streams chunks (${token})`);
  for (const token of ['drawSky', 'setPlanetEnvironment', 'landSkies', 'REFERENCE_MAPS', 'loadGameData'])
    assert.ok(src.includes(token), `world.js reuses authored skies (${token})`);
  for (const token of ['biomeref', 'getBiomeReference', 'resolveWater', 'scatterProps', 'PROP_BUDGET', 'mountProps', 'propAllow'])
    assert.ok(src.includes(token), `world.js resolves real layers/props (${token})`);
}

// --- rpg.html big-field demos ---
{
  const html = read('rpg.html');
  assert.ok(html.includes('rpg.html?planet=7&biome=arid&n=512'), 'links the big arid stream demo');
  assert.ok(html.includes('rpg.html?planet=7&biome=snow&n=512'), 'links the big snow stream demo');
  assert.ok(html.includes('rpg.html?planet=7&biome=forest'), 'links the forest walk demo');
  assert.ok(html.includes('FIELD_MAX'), 'validates n against FIELD_MAX');
  for (const b of ['forest', 'grass', 'volcanic', 'swamp', 'urban']) assert.ok(html.includes(b), `rpg.html documents ${b}`);
}

console.log('ok test-rpg-hito3.mjs');
