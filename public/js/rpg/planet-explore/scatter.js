// HITO 3 - deterministic scatter of rocks/debris over streamed chunks.
//
// Placement is pure (seeded hash of chunk + index, rejected by slope and
// layer kind), so every client and every visit agrees. Rendering uses one
// THREE.InstancedMesh per chunk: evicting the chunk frees its instances
// with it. Meshes are procedural placeholder rocks; the placement engine
// stays valid when vanilla ALO props take over (HITO 8).
//
// Zero static imports: scatterChunk() runs in Node tests.
import { CELL } from './gen.js';
import { CHUNK_CELLS } from './chunks.js';

/** Max instances per chunk mesh (bounds GPU + CPU per chunk). */
export const SCATTER_BUDGET = 48;
/** Cells of margin inside the chunk where nothing spawns (seam safety). */
export const SCATTER_MARGIN = 1;

function hash4(seed, cx, cy, i, salt) {
  let h =
    (Math.imul(seed, 374761393) +
      Math.imul(cx, 668265263) +
      Math.imul(cy, 2246822519) +
      Math.imul(i, 3266489917) +
      Math.imul(salt, 974634211)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic placements inside one chunk window.
 * @param {object} field global field from generateField().
 * @param {number[]} kinds layer kinds eligible for scatter.
 * @param {number} slopeMax reject cells steeper than this (world units/cell).
 */
export function scatterChunk(field, cx, cy, seed, { budget = SCATTER_BUDGET, kinds = [5], slopeMax = 30 } = {}) {
  const n = field.size;
  const ox = cx * CHUNK_CELLS,
    oy = cy * CHUNK_CELLS;
  const w = Math.min(CHUNK_CELLS, n - ox);
  const hgt = Math.min(CHUNK_CELLS, n - oy);
  if (w <= 2 || hgt <= 2) return [];
  const out = [];
  const kindSet = new Set(kinds);
  for (let i = 0; i < budget * 4 && out.length < budget; i++) {
    const gx = ox + SCATTER_MARGIN + Math.floor(hash4(seed, cx, cy, i, 11) * (w - 2 * SCATTER_MARGIN));
    const gy = oy + SCATTER_MARGIN + Math.floor(hash4(seed, cx, cy, i, 77) * (hgt - 2 * SCATTER_MARGIN));
    const gi = Math.min(n - 1, gy) * n + Math.min(n - 1, gx);
    if (!kindSet.has(field.layerIndex[gi])) continue;
    if (field.step && field.step[gi] > slopeMax) continue;
    const s = 6 + hash4(seed, cx, cy, i, 131) * 22;
    out.push({
      x: gx * CELL + (hash4(seed, cx, cy, i, 197) - 0.5) * CELL,
      y: gy * CELL + (hash4(seed, cx, cy, i, 263) - 0.5) * CELL,
      z: field.heights[gi] - s * 0.35,
      s,
      rot: hash4(seed, cx, cy, i, 331) * Math.PI * 2,
      variant: Math.floor(hash4(seed, cx, cy, i, 397) * 3),
      tint: 0.82 + hash4(seed, cx, cy, i, 463) * 0.3
    });
  }
  return out;
}

/** Three procedural rock variants (shared across all chunk meshes). */
export function buildRockVariants(THREE, seed = 1) {
  const geoms = [];
  for (let v = 0; v < 3; v++) {
    const g = new THREE.IcosahedronGeometry(10, 0);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const j = 0.72 + hash4(seed, v, i, 7, 13) * 0.56;
      p.setXYZ(i, p.getX(i) * j, p.getY(i) * j * 0.75, p.getZ(i) * j);
    }
    g.computeVertexNormals();
    geoms.push(g);
  }
  return geoms;
}

/** One InstancedMesh for a chunk's placements (caller disposes with chunk). */
export function buildScatterMesh(THREE, placements, geoms, material) {
  const perVariant = [[], [], []];
  for (const p of placements) perVariant[p.variant % perVariant.length].push(p);
  const group = new THREE.Group();
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const S = new THREE.Vector3();
  const P = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  const C = new THREE.Color();
  perVariant.forEach((list, vi) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geoms[vi], material, list.length);
    list.forEach((p, k) => {
      P.set(p.x, p.y, p.z);
      Q.setFromAxisAngle(Z, p.rot);
      S.set(p.s / 10, p.s / 10, p.s / 10);
      M.compose(P, Q, S);
      mesh.setMatrixAt(k, M);
      mesh.setColorAt(k, C.setScalar(p.tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  });
  return group;
}
