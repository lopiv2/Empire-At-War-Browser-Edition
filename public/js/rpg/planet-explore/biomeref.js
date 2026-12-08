// Runtime biome reference: real layers, water, clouds, skies and props.
//
// gen.js ships baked tables only for arid/snow. Every other biome resolves
// its look from a REAL land map at boot: a planet of that terrain supplies
// its Land_Tactical_Map, loadMap() parses it, and this module derives:
//   - layers: the map's own layer objects, ordered by role (so gen.js role
//     codes read as final layer indices without rewriting layerIndex),
//   - water/clouds: the map's own, with the level refit to generated heights,
//   - props: decor candidates from the map's objects (trees, rocks,
//     buildings), placed deterministically by scatter.js.
//
// Nothing is invented: unknown map names are never guessed. When no planet
// or map resolves, the caller falls back to the baked arid tables.
//
// Browser-only (dynamic engine imports). scatter.js stays dependency-free.
import { ROLES, ROLE_PATTERNS, TERRAIN_RX } from './gen.js';

/** Planets of a biome, by Terrain string: real map candidates, sorted. */
export async function findBiomeMaps(db, biome) {
  const rx = TERRAIN_RX[biome];
  if (!rx) return [];
  const out = [];
  for (const t of db.types.values()) {
    let map = '';
    try {
      map = (t.str('Land_Tactical_Map') || '').trim();
    } catch {
      continue;
    }
    if (!map) continue;
    let terr = '';
    try {
      terr = t.str('Terrain') || '';
    } catch {}
    if (!rx.test(terr)) continue;
    out.push({ name: t.name, terrain: terr, map });
  }
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return out;
}

/** First loadable map of the candidates (tries a bare name + '.TED'). */
export async function loadFirstMap(candidates, limit = 4) {
  const { loadMap } = await import('../../ted.js');
  for (const c of candidates.slice(0, limit)) {
    for (const name of [c.map, c.map + '.TED']) {
      if (!/\.ted$/i.test(name)) continue;
      try {
        const map = await loadMap(name);
        if (map && map.terrain && map.terrain.layers && map.terrain.layers.length) return { map, candidate: c, file: name };
      } catch {}
    }
  }
  return null;
}

/** Per-layer stats of a parsed terrain: reuse count + mean slope. */
function layerStats(terrain) {
  const n = terrain.size,
    counts = new Map(),
    slopes = new Map();
  const at = (x, y) => terrain.heights[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        L = terrain.layerIndex[i];
      counts.set(L, (counts.get(L) || 0) + 1);
      const s = Math.max(Math.abs(at(x + 1, y) - at(x - 1, y)) / 2, Math.abs(at(x, y + 1) - at(x, y - 1)) / 2);
      const prev = slopes.get(L);
      if (!prev) slopes.set(L, { sum: s, n: 1 });
      else {
        prev.sum += s;
        prev.n++;
      }
    }
  }
  return { counts, slopes };
}

/** Resolve real layers in role order (ROLES[biome]); unmatched roles reuse base. */
export function resolveRoles(biome, layers, stats) {
  const roles = ROLES[biome] || [],
    patterns = ROLE_PATTERNS[biome] || {},
    nameOf = L => `${L.texture || ''} ${L.bump || ''}`;
  const usable = layers.map((L, i) => i).filter(i => !layers[i].hole);
  const pool = usable.length ? usable : layers.map((L, i) => i);
  const ordered = [...pool].sort((a, b) => (stats.counts.get(b) || 0) - (stats.counts.get(a) || 0));
  const used = new Set(),
    out = [];
  for (const role of roles) {
    const pats = patterns[role] || [];
    let idx = pool.find(i => !used.has(i) && pats.some(rx => rx.test(nameOf(layers[i]))));
    if (idx === undefined || idx < 0) idx = ordered.find(i => !used.has(i)) ?? ordered[0] ?? 0;
    used.add(idx);
    out.push(layers[idx]);
  }
  return out;
}

/** Quantile of a Float32Array (copies + sorts; one-time per world). */
function quantile(values, q) {
  const sorted = Float32Array.from(values).sort();
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** Refit the reference water level to generated heights, keeping the
 *  author's drowned fraction (clamped so swamps stay walkable). */
export function resolveWater(refWater, refHeights, genHeights) {
  if (!refWater || refWater.mode !== 1) return refWater;
  let wet = 0;
  for (let i = 0; i < refHeights.length; i++) if (refHeights[i] < refWater.level) wet++;
  const frac = Math.min(0.35, Math.max(0.02, wet / Math.max(1, refHeights.length)));
  return { ...refWater, level: quantile(genHeights, frac) };
}

const KIND_OF = { tree: 'tree', rock: 'rock', building: 'building', prop: 'prop' };

/** Decor candidates from map objects: real models, no units/spawners/heroes. */
export function pickProps(objects) {
  const out = [];
  for (const o of objects || []) {
    const t = o && o.type;
    if (!t) continue;
    let file = '';
    try {
      file = (t.str('Land_Model_Name') || '').trim();
    } catch {
      continue;
    }
    if (!file) continue;
    try {
      if (t.list('Company_Units').length || t.list('Squadron_Units').length) continue;
      if (t.bool('Is_Named_Hero') || t.bool('Is_Hero')) continue;
      const cats = t.categories ? t.categories() : new Set();
      if (cats.has('INFANTRY') || cats.has('VEHICLE') || cats.has('AIR')) continue;
    } catch {}
    if (/marker|spawn|capture|controller/i.test(t.name)) continue;
    const hay = `${t.name} ${file}`;
    let kind = KIND_OF.prop;
    if (/tree|palm|fern|vegetat|flora|bush|shrub|forest|jungle|vine|shroom|mushroom/i.test(hay)) kind = 'tree';
    else if (/rock|boulder|stone|rubble|stalag|crystal/i.test(hay)) kind = 'rock';
    else {
      let structure = false;
      try {
        structure = (t.categories ? t.categories() : new Set()).has('STRUCTURE');
      } catch {}
      if (structure || /building|hut|house|tower|dome|shelter|hangar|bunker|facility|outpost|turret|wall|bridge|antenna|dish/i.test(hay))
        kind = 'building';
    }
    let scale = 1;
    try {
      scale = o.scale || t.num('Scale_Factor', 1) || 1;
    } catch {}
    out.push({ file, kind, scale, type: t.name });
  }
  // deterministic, deduplicated by model
  const seen = new Set();
  return out
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .filter(p => (seen.has(p.file) ? false : (seen.add(p.file), true)));
}

/** Full reference for a biome: baked (arid/snow) or resolved from a map. */
export async function getBiomeReference(db, biome, baked, fallbackMap) {
  if (baked && baked.layers) {
    // Baked look; still load the map for its real sky + props.
    let map = null,
      file = fallbackMap;
    try {
      const loaded = await loadFirstMap([{ map: fallbackMap }], 1);
      if (loaded) {
        map = loaded.map;
        file = loaded.file;
      }
    } catch {}
    return {
      layers: baked.layers,
      water: baked.water,
      clouds: baked.clouds,
      roles: null,
      map,
      mapFile: file,
      props: pickProps(map ? map.objects : []),
      source: map ? 'baked+map' : 'baked'
    };
  }
  const candidates = await findBiomeMaps(db, biome);
  const loaded = await loadFirstMap(candidates);
  if (!loaded) return null;
  const { map } = loaded,
    terrain = map.terrain,
    stats = layerStats(terrain),
    layers = resolveRoles(biome, terrain.layers, stats);
  return {
    layers,
    water: terrain.water,
    clouds: terrain.clouds,
    roles: ROLES[biome] || null,
    map,
    mapFile: loaded.file,
    refHeights: terrain.heights,
    refSize: terrain.size,
    props: pickProps(map.objects),
    source: 'map'
  };
}
