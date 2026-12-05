// HITO 1 — consultas de terreno de solo lectura (reusan heightAt/surfaceAt).
// Sin imports estáticos a game/* (import() perezoso). Seguro en Node.
const live = () => globalThis.game || null;
const terrainOf = game => game?.world?.terrain || game?.map?.terrain || null;

export const hasTerrain = (game = live()) => !!terrainOf(game);

/** Metadatos del terreno cargado (tamaño, agua, nº de layers). */
export function describeTerrain(game = live()) {
  const T = terrainOf(game);
  if (!T) return { ok: false, reason: 'no terrain loaded (land battle only)' };
  return {
    ok: true,
    size: T.size,
    cells: T.size * T.size,
    water: T.water ? { on: !!T.water.on, level: T.water.level, mode: T.water.mode } : null,
    layers: T.layers.length,
    passability: !!T.passability
  };
}

/** Altura en (x, y) con la misma función que el juego. */
export async function queryHeight(game = live(), x, y) {
  const T = terrainOf(game);
  if (!T) return { ok: false, reason: 'no terrain loaded' };
  const { heightAt } = await import('../game/terrain.js');
  return { ok: true, x, y, height: heightAt(T, x, y) };
}

/** Superficie gameplay en (x, y): agua por nivel, si no el kind del layer. */
export async function querySurface(game = live(), x, y) {
  const T = terrainOf(game);
  if (!T) return { ok: false, reason: 'no terrain loaded' };
  const { surfaceAt, SURFACES } = await import('../game/landsurface.js');
  const s = surfaceAt(T, x, y);
  return { ok: true, x, y, surface: s, surfaceName: SURFACES[s] ?? s };
}
