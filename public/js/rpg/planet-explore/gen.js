// HITO 2 - deterministic procedural terrain.
//
// Builds a terrain object with the exact shape produced by parseTerrain()
// (public/js/ted.js), so the untouched engine (buildTerrain, heightAt,
// surfaceAt, LandWorld) consumes it as if it came from a .TED file.
//
// Layer textures and parameters below are REAL values dumped from the game:
//   arid <- _LAND_PLANET_TATOOINE_02.TED
//   snow <- _LAND_PLANET_HOTH_02.TED
// (see tools/dump-terrain-reference.mjs). Nothing here is invented.
//
// The module has zero imports on purpose: it must run in Node (tests),
// Web Workers (HITO 3 chunk streaming) and the browser.
export const CELL = 20; // must match CELL in public/js/game/terrain.js
export const MAX_SIZE = 128; // single-mesh prototype cap (see PLANET_TERRAIN_AUDIT: no chunking yet)
export const SUPPORTED_BIOMES = ['arid', 'snow'];

// Surface kinds follow public/js/game/landsurface.js SURFACES order:
// 0 default, 1 grass, 2 dirt, 3 snow, 4 water, 5 concrete, 6 mud, 7 ice...
const KIND = { DEFAULT: 0, GRASS: 1, DIRT: 2, SNOW: 3, CONCRETE: 5, ICE: 7 };

// Passability flags follow TERRAIN in public/js/game/landtables.js
// (land.js: cells without a textured ground, or steep ones, read as blocked).
const CLEAR = 0;
const IMPASSABLE = 256;
// A height delta across one cell above this (world units) blocks movement.
const MAX_STEP = 34;

/** mulberry32: small deterministic PRNG, one stream per terrain. */
function rng32(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer lattice hash -> [0, 1). Same input, same output, every platform. */
function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 974634211)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = t => t * t * (3 - 2 * t);

/** Seeded value noise in cell space. */
function makeNoise(seed) {
  return (x, y) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      xf = x - xi,
      yf = y - yi;
    const a = hash2(xi, yi, seed),
      b = hash2(xi + 1, yi, seed),
      c = hash2(xi, yi + 1, seed),
      d = hash2(xi + 1, yi + 1, seed);
    const u = fade(xf),
      v = fade(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Fractal Brownian motion over the value noise. */
function fbm(noise, x, y, octaves) {
  let sum = 0,
    amp = 0.5,
    norm = 0,
    fx = x,
    fy = y;
  for (let o = 0; o < octaves; o++) {
    sum += noise(fx, fy) * amp;
    norm += amp;
    fx = fx * 2.03 + 11.7;
    fy = fy * 2.03 + 5.3;
    amp *= 0.5;
  }
  return sum / norm; // [0, 1]
}

/** Ridged variant (mountain crests): 1 on crests, 0 in valleys. */
function ridged(noise, x, y, octaves) {
  return 1 - Math.abs(fbm(noise, x, y, octaves) * 2 - 1);
}

// ---------------------------------------------------------------------------
// Biome layer tables (verbatim reference values; kind/tile/tilt/specular
// drive gameplay tint + texture tiling exactly like the authored maps).
// ---------------------------------------------------------------------------
const layer = (
  texture,
  bump,
  kind,
  tile = 215,
  turn = 0,
  tilt = 0,
  diffuse = [1, 1, 1],
  specular = [1, 1, 1],
  shininess = 64.23999786376953
) => ({
  texture,
  bump,
  tile,
  turn,
  tilt,
  diffuse,
  specular,
  shininess,
  kind,
  hole: false
});

const BIOMES = {
  arid: {
    // Tatooine: water off, far below the dunes.
    water: {
      mode: 0,
      level: -200,
      reflect: 0.5,
      bend: 0.5,
      bendUnder: 0.5,
      tintAlpha: 0.5,
      tint: [1, 1, 1],
      glint: [1, 1, 1],
      textures: ['W_WaterBump00.tga', 'W_WaterBump00.tga', ''],
      fade: 10,
      least: 0,
      ripples: []
    },
    relief: { baseFreq: 0.016, baseAmp: 46, detailFreq: 0.09, detailAmp: 9 },
    clouds: { texture: 'W_Clouds00.tga', tile: 1000, drift: [3, 1, 0] }, // arid haze drift (terrain-shader cloud layer)
    layers: [
      layer('W_Sand_Smth00.tga', 'W_Sand_Smth00_B.tga', KIND.DIRT), // 0 smooth sand (base)
      layer('W_Sand00.tga', 'W_Sand00_B.tga', KIND.DIRT), // 1 sand
      layer('W_Sand_Rdg00.tga', 'W_Sand_Rdg00_B.tga', KIND.DIRT, 215, 4.823390483856201), // 2 dune ridges
      layer('W_TatRock01.tga', 'W_TatRock01_B.tga', KIND.CONCRETE, 215, 6.19521951675415), // 3 rock (steep)
      layer('W_TatRockChannel.tga', 'W_TatRockChannel_B.tga', KIND.DIRT, 215, 1.6057028770446777, 0, [1, 1, 1], [1, 1, 1], 64), // 4 dry channels
      layer('W_Desert_DirtMatt00.tga', 'W_Desert_DirtMatt00_B.tga', KIND.DIRT, 215, 0, 0, [1, 1, 1], [1, 1, 1], 64), // 5 dirt flats
      layer(
        'W_Gravel00.tga',
        'W_Gravel00_B.tga',
        KIND.DIRT,
        215,
        0,
        0,
        [1, 0.9215686321258545, 0.8666666746139526],
        [1, 1, 1],
        64.23999786376953
      ), // 6 gravel
      layer('W_Desert_Rock01.tga', 'W_Desert_Rock01_B.tga', KIND.DIRT, 215, 0, 0, [1, 1, 1], [1, 1, 1], 64) // 7 high desert rock
    ]
  },
  snow: {
    // Hoth: water off at level 0.
    water: {
      mode: 0,
      level: 0,
      reflect: 0.5,
      bend: 0.5,
      bendUnder: 0.5,
      tintAlpha: 0.5,
      tint: [1, 1, 1],
      glint: [1, 1, 1],
      textures: ['W_WaterBump00.tga', '', ''],
      fade: 10,
      least: 0,
      ripples: []
    },
    relief: { baseFreq: 0.014, baseAmp: 90, detailFreq: 0.07, detailAmp: 14, peakAmp: 120 },
    clouds: { texture: 'W_Clouds00.tga', tile: 1000, drift: [6, 3, 0] }, // snow storm drift (terrain-shader cloud layer)
    layers: [
      layer(
        'W_Snow_Sm.tga',
        'W_Bump_Swails00_B.tga',
        KIND.SNOW,
        215,
        0,
        0,
        [1, 1, 1],
        [0.5215686559677124, 0.5215686559677124, 0.5215686559677124]
      ), // 0 smooth snow (base)
      layer(
        'W_Snow_Rgh.tga',
        'W_Snow_Rgh_B.tga',
        KIND.SNOW,
        215,
        0,
        0,
        [1, 1, 1],
        [0.23137253522872925, 0.23137253522872925, 0.23137253522872925]
      ), // 1 rough snow
      layer(
        'W_Snow_Rgh2.tga',
        'W_Snow_Rgh2_B.tga',
        KIND.SNOW,
        215,
        0,
        0,
        [1, 1, 1],
        [0.6509804129600525, 0.6509804129600525, 0.6509804129600525]
      ), // 2 snowfields
      layer(
        'W_Ice_Rdg1.tga',
        'W_Ice_Rdg1_B.tga',
        KIND.SNOW,
        215,
        0,
        0,
        [1, 1, 1],
        [0.6823529005050659, 0.6823529005050659, 0.6823529005050659]
      ), // 3 ice ridges
      layer(
        'W_Ice_Rgh1.tga',
        'W_Ice_Rgh1_B.tga',
        KIND.SNOW,
        215,
        0,
        0,
        [1, 1, 1],
        [0.584313690662384, 0.584313690662384, 0.584313690662384]
      ), // 4 rough ice
      layer(
        'W_Rock00.tga',
        'W_Rock00_B.tga',
        KIND.CONCRETE,
        215,
        2.775073289871216,
        0,
        [1, 1, 1],
        [0.29803919792175293, 0.29803919792175293, 0.29803919792175293]
      ), // 5 rock (steep)
      layer('W_Mnt00.tga', 'W_Mnt00_B.tga', KIND.CONCRETE, 178.89999389648438, 3.9207072257995605), // 6 high mountain
      layer('W_SnowIce_Rock.tga', 'W_SnowIce_Rock_B.tga', KIND.ICE, 215, 0, 0, [1, 1, 1], [1, 1, 1], 64), // 7 exposed icy rock
      layer('W_Snow_GrassRock00.tga', 'W_Temperate_GrassRock00_B.tga', KIND.GRASS, 215, 2.6005403995513916, 0, [1, 1, 1], [1, 1, 1], 64) // 8 sheltered slopes
    ]
  }
};

/** Hard cap for worker-generated fields (1024² cells ≈ 14 MB of grids). */
export const FIELD_MAX = 1024;

/**
 * Generates the raw field grids (heights, layers, shade, passability).
 * Uncapped up to FIELD_MAX: chunk streaming (HITO 3) slices meshes out of
 * the global field, so the field itself may be far bigger than one mesh.
 * Deterministic: same seed + params => byte-identical grids.
 *
 * @param {number} seed any integer; drives relief, domain offset and patches.
 * @param {number} n cells per side, integer in [16, FIELD_MAX].
 * @param {string} biome one of SUPPORTED_BIOMES.
 */
export function generateField(seed, n, biome = 'arid') {
  if (!Number.isInteger(n) || n < 16 || n > FIELD_MAX) throw new Error(`n must be an integer in [16, ${FIELD_MAX}] (got ${n})`);
  if (!BIOMES[biome]) throw new Error(`unknown biome ${JSON.stringify(biome)} (supported: ${SUPPORTED_BIOMES.join(', ')})`);
  const B = BIOMES[biome];
  const rand = rng32(seed);
  const domain = { ox: rand() * 4096, oy: rand() * 4096, salt: (rand() * 0xffffffff) >>> 0 };
  const noise = makeNoise(domain.salt);
  const { baseFreq, baseAmp, detailFreq, detailAmp, peakAmp = 0 } = B.relief;

  const heights = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const wx = x + domain.ox,
        wy = y + domain.oy;
      let h = (fbm(noise, wx * baseFreq, wy * baseFreq, 4) - 0.5) * 2 * baseAmp;
      h += (fbm(noise, wx * detailFreq + 300, wy * detailFreq - 140, 3) - 0.5) * 2 * detailAmp;
      if (peakAmp > 0) {
        const mask = fbm(noise, wx * baseFreq * 0.5 + 900, wy * baseFreq * 0.5 - 600, 3);
        if (mask > 0.55) h += ridged(noise, wx * baseFreq * 1.6, wy * baseFreq * 1.6, 4) * peakAmp * ((mask - 0.55) / 0.45);
      }
      heights[y * n + x] = h;
    }
  }

  // Slope per cell (world units of height delta across one cell).
  const step = new Float32Array(n * n);
  const at = (x, y) => heights[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      step[y * n + x] = Math.max(Math.abs(at(x + 1, y) - at(x - 1, y)) / 2, Math.abs(at(x, y + 1) - at(x, y - 1)) / 2);

  const layerIndex = new Uint8Array(n * n);
  const patch = (x, y, s, f = 0.06) => fbm(noise, (x + domain.ox) * f + s, (y + domain.oy) * f - s, 3);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        h = heights[i],
        s = step[i];
      let L;
      if (biome === 'arid') {
        if (s > 26)
          L = 3; // cliffs read as rock
        else if (patch(x, y, 500, 0.045) > 0.62 && s < 12)
          L = 4; // dry channels on flats
        else if (h > baseAmp * 0.55)
          L = 7; // high desert rock
        else if (patch(x, y, 900, 0.08) > 0.6)
          L = 2; // dune ridges
        else if (patch(x, y, 1300, 0.11) > 0.62)
          L = 6; // gravel spreads
        else if (patch(x, y, 1700, 0.05) > 0.58)
          L = 5; // dirt flats
        else L = patch(x, y, 2100, 0.13) > 0.5 ? 0 : 1; // sand variation
      } else {
        if (h > baseAmp + peakAmp * 0.45)
          L = 6; // peaks
        else if (s > 26)
          L = 5; // steep rock
        else if (h > baseAmp * 0.4 && s > 14)
          L = 7; // exposed icy rock
        else if (patch(x, y, 700, 0.05) < 0.38 && h < 0)
          L = 8; // sheltered low slopes
        else if (patch(x, y, 1100, 0.07) > 0.62 && s < 10)
          L = 3; // ice fields
        else if (patch(x, y, 1500, 0.09) > 0.6)
          L = 4; // rough ice
        else L = patch(x, y, 1900, 0.12) > 0.55 ? 1 : patch(x, y, 2300, 0.12) > 0.45 ? 2 : 0; // snow variation
      }
      layerIndex[i] = L;
    }
  }

  // Engine default when a map carries no baked shading: flat 254.
  const shade = new Uint8Array(n * n).fill(254);

  const passability = new Uint32Array(n * n);
  for (let i = 0; i < n * n; i++) passability[i] = step[i] > MAX_STEP ? IMPASSABLE : CLEAR;

  return {
    size: n,
    width: n,
    depth: n,
    heights,
    layerIndex,
    shade,
    step,
    layers: B.layers,
    water: B.water,
    clouds: B.clouds,
    passability
  };
}

/**
 * Generates a terrain compatible with parseTerrain() output.
 * Single-mesh safety cap (MAX_SIZE): bigger worlds stream chunk meshes out
 * of generateField() instead (see chunks.js). Deterministic.
 *
 * @param {number} seed any integer; drives relief, domain offset and patches.
 * @param {{n?: number, biome?: 'arid' | 'snow'}} opts n = cells per side (<= MAX_SIZE).
 */
export function makePlanetTerrain(seed, { n = 96, biome = 'arid' } = {}) {
  if (!Number.isInteger(n) || n < 16 || n > MAX_SIZE) throw new Error(`n must be an integer in [16, ${MAX_SIZE}] (got ${n})`);
  const f = generateField(seed, n, biome);
  const { step, ...terrain } = f;
  return terrain;
}
