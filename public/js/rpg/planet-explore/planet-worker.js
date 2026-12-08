// HITO 3 - dedicated worker for procedural field generation.
//
// Heavy grids (up to 1024²) are generated off the main thread so streaming
// never hitches walking. The worker owns no game code: it only runs the
// zero-dependency generator. Callers that lack Worker support fall back to
// a synchronous generateField() call (same output, same seed).
import { generateField } from './gen.js';

/** Pure handler, also exercised by Node tests (no Worker needed). */
export async function handleFieldRequest({ seed, n, biome }) {
  const f = generateField(seed, n, biome);
  return {
    size: f.size,
    heights: f.heights,
    layerIndex: f.layerIndex,
    shade: f.shade,
    step: f.step,
    passability: f.passability,
    layers: f.layers,
    water: f.water,
    clouds: f.clouds,
    roles: f.roles || null
  };
}

const transferable = r => [r.heights.buffer, r.layerIndex.buffer, r.shade.buffer, r.step.buffer, r.passability.buffer];

if (typeof onmessage !== 'undefined') {
  onmessage = async e => {
    try {
      const r = await handleFieldRequest(e.data);
      postMessage({ ok: true, ...r }, transferable(r));
    } catch (err) {
      postMessage({ ok: false, reason: err.message });
    }
  };
}
