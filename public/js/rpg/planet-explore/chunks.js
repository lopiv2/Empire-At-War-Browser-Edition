// HITO 3 - chunked streaming of generated terrain.
//
// A chunk is a CHUNK_CELLS x CHUNK_CELLS window of the global field.
// Meshes are built per chunk (shared engine material, see world.js) and
// streamed by distance with LRU eviction, so world size is bounded by the
// load radius instead of the field size. LOD far chunks subsample the same
// field, and every chunk carries a drop skirt that hides LOD seams.
//
// This module is pure logic + raw attribute arrays (no THREE, no DOM):
// world.js turns the arrays into BufferGeometry. Unit-testable in Node.
import { CELL } from './gen.js';
import { lodForDistance, stepForLod } from './lod.js';

export const CHUNK_CELLS = 32; // cells per chunk side (LOD0 => 33x33 verts)
export const LOAD_RADIUS = 3; // Chebyshev radius in chunks (7x7 = 49 max)
export const SKIRT_DROP = 14; // world units the border curtain falls

export const keyOf = (cx, cy, lod) => `${cx},${cy}@${lod}`;

/** Chunk coordinates holding world position (x, y). Clamped to >= 0. */
export function chunkOf(x, y) {
  const s = CHUNK_CELLS * CELL;
  return { cx: Math.max(0, Math.floor(x / s)), cy: Math.max(0, Math.floor(y / s)) };
}

/**
 * Desired chunk set around the player chunk, nearest first.
 * @param {number} gridChunks chunks per side of the field (clamps the set).
 */
export function selectChunks(pcx, pcy, gridChunks, radius = LOAD_RADIUS) {
  const out = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = pcx + dx,
        cy = pcy + dy;
      if (cx < 0 || cy < 0 || cx >= gridChunks || cy >= gridChunks) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      out.push({ cx, cy, lod: lodForDistance(d), dist: d });
    }
  out.sort((a, b) => a.dist - b.dist || a.cy - b.cy || a.cx - b.cx);
  return out;
}

/**
 * Slices a chunk window out of the global field. LOD1 subsamples every
 * 2nd cell inside the same window, so footprints always tile seamlessly.
 * Edge chunks clamp per axis (rectangular where the field ends) instead
 * of reading out of bounds; neighbours always share an exact border row.
 * Returns a terrain-shaped object ({size/width/depth, heights, layerIndex,
 * shade, layers, water, clouds}) plus its cell origin {ox, oy}.
 */
export function sliceField(field, cx, cy, lod = 0) {
  const step = stepForLod(lod);
  const n = field.size;
  const ox = cx * CHUNK_CELLS,
    oy = cy * CHUNK_CELLS;
  const sx = Math.min(CHUNK_CELLS, n - 1 - ox);
  const sy = Math.min(CHUNK_CELLS, n - 1 - oy);
  if (sx <= 0 || sy <= 0) return null;
  const W = Math.floor(sx / step) + 1,
    H = Math.floor(sy / step) + 1;
  const heights = new Float32Array(W * H);
  const layerIndex = new Uint8Array(W * H);
  const shade = new Uint8Array(W * H);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const gx = Math.min(n - 1, ox + i * step),
        gy = Math.min(n - 1, oy + j * step);
      const gi = gy * n + gx,
        li = j * W + i;
      heights[li] = field.heights[gi];
      layerIndex[li] = field.layerIndex[gi];
      shade[li] = field.shade[gi];
    }
  return {
    t: { size: W, width: W, depth: H, heights, layerIndex, shade, layers: field.layers, water: field.water, clouds: field.clouds },
    ox,
    oy,
    lod,
    cells: Math.max(sx, sy)
  };
}

/**
 * Layer blend per quad corner. Mirrors quadLayers() in
 * public/js/game/terrain.js so chunk meshes shade exactly like the
 * engine-built ground (same slot map from t.paint.slot).
 */
function quadLayers(t, slot, quad) {
  const any = quad.find(i => slot.has(t.layerIndex[i]));
  return quad.map(i => slot.get(t.layerIndex[slot.has(t.layerIndex[i]) ? i : any]) ?? 0);
}

/**
 * Raw attribute arrays for one chunk mesh (same layout buildTerrain uses:
 * position/normal/layers/corner/shade), plus a drop skirt around the
 * border that hides LOD seams and the world edge.
 *
 * @param {{t: object, ox: number, oy: number}} sliced output of sliceField.
 * @param {Map} slot layer-index -> material slot (from t.paint.slot).
 */
export function chunkArrays(sliced, slot) {
  const { t, ox, oy, lod } = sliced;
  const step = stepForLod(lod);
  const W = t.width,
    H = t.depth,
    h = t.heights;
  // Per-vertex normals, same central-difference formula as buildTerrain,
  // scaled by the LOD step (far verts are `step` cells apart).
  const normals = new Float32Array(W * H * 3);
  const HV = (x, y) => h[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const nx = (HV(x - 1, y) - HV(x + 1, y)) / (2 * CELL * step),
        ny = (HV(x, y - 1) - HV(x, y + 1)) / (2 * CELL * step),
        len = Math.hypot(nx, ny, 1),
        o = (y * W + x) * 3;
      normals[o] = nx / len;
      normals[o + 1] = ny / len;
      normals[o + 2] = 1 / len;
    }
  const quads = (W - 1) * (H - 1);
  const tris = quads * 2;
  // Extra verts for the skirt: border edges, 2 verts per quad strip.
  const skirtQuads = (W - 1) * 2 + (H - 1) * 2;
  const totalTris = tris + skirtQuads * 2;
  const pos = new Float32Array(totalTris * 9);
  const nor = new Float32Array(totalTris * 9);
  const lay = new Float32Array(totalTris * 12);
  const cor = new Float32Array(totalTris * 6);
  const sh = new Float32Array(totalTris * 3);
  let v = 0;
  const push = (gx, gy, L, cx, cy, shade, drop = 0) => {
    const o = v * 3;
    // Local grid indices map back to global cells through the LOD step,
    // so every LOD spans the exact same world window (no gaps/overlaps).
    pos[o] = (ox + gx * step) * CELL;
    pos[o + 1] = (oy + gy * step) * CELL;
    pos[o + 2] = h[gy * W + gx] - drop;
    const no = (gy * W + gx) * 3;
    nor[o] = normals[no];
    nor[o + 1] = normals[no + 1];
    nor[o + 2] = normals[no + 2];
    lay.set(L, v * 4);
    cor[v * 2] = cx;
    cor[v * 2 + 1] = cy;
    sh[v] = Math.min(1, shade / 254);
    v++;
  };
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const a = y * W + x,
        b = a + 1,
        c = a + W,
        d = c + 1;
      const L = quadLayers(t, slot, [a, b, c, d]);
      push(x, y, L, 0, 0, t.shade[a]);
      push(x + 1, y, L, 1, 0, t.shade[b]);
      push(x + 1, y + 1, L, 1, 1, t.shade[d]);
      push(x, y, L, 0, 0, t.shade[a]);
      push(x + 1, y + 1, L, 1, 1, t.shade[d]);
      push(x, y + 1, L, 0, 1, t.shade[c]);
    }
  // Skirt: a downward curtain around the border, same layers as the edge.
  const edge = [];
  for (let x = 0; x < W - 1; x++) edge.push([x, 0, x + 1, 0]);
  for (let x = 0; x < W - 1; x++) edge.push([x + 1, H - 1, x, H - 1]);
  for (let y = 0; y < H - 1; y++) edge.push([0, y + 1, 0, y]);
  for (let y = 0; y < H - 1; y++) edge.push([W - 1, y, W - 1, y + 1]);
  for (const [x0, y0, x1, y1] of edge) {
    const a = y0 * W + x0,
      b = y1 * W + x1;
    const L = quadLayers(t, slot, [a, b, b, a]);
    push(x0, y0, L, 0, 0, t.shade[a]);
    push(x1, y1, L, 1, 0, t.shade[b]);
    push(x1, y1, L, 1, 0, t.shade[b], SKIRT_DROP);
    push(x0, y0, L, 0, 0, t.shade[a]);
    push(x1, y1, L, 1, 0, t.shade[b], SKIRT_DROP);
    push(x0, y0, L, 0, 0, t.shade[a], SKIRT_DROP);
  }
  return { pos, nor, lay, cor, sh, verts: v, tris: totalTris };
}

/**
 * Keeps the loaded-chunk map bounded: drops every key not wanted.
 * Returns the evicted [key, entry] pairs so the caller can dispose meshes.
 * A chunk that changed LOD is rebuilt, so exact keys must match.
 */
export function pruneCache(loaded, wanted) {
  const keep = new Set(wanted.map(w => keyOf(w.cx, w.cy, w.lod)));
  const evicted = [];
  for (const k of [...loaded.keys()].sort()) {
    if (!keep.has(k)) {
      evicted.push([k, loaded.get(k)]);
      loaded.delete(k);
    }
  }
  return evicted;
}
