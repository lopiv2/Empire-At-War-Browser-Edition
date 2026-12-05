// HITO 1 — guardado: describir formato + snapshot de lectura.
// restore/apply quedan fuera (HITO 4/6 persistencia). Sin imports estáticos.
// Seguro en Node (los import() solo se ejecutan al llamar).
const live = () => globalThis.game || null;

/** Formato de guardado propio del motor (ver savegame.js). */
export async function describeSaveSupport() {
  const m = await import('../game/savegame.js');
  return { version: m.SAVE_VERSION, modes: m.MODES };
}

const KNOWN_MODES = ['space', 'land', 'galactic'];

/** Chequeo de forma de un snapshot (no valida contenido). */
export function validateSnapshotShape(s) {
  if (!s || typeof s !== 'object') return { ok: false, reason: 'not an object' };
  if (typeof s.version !== 'number') return { ok: false, reason: 'missing version' };
  if (!KNOWN_MODES.includes(s.mode)) return { ok: false, reason: 'unknown mode' };
  return { ok: true, version: s.version, mode: s.mode };
}

/** Snapshot real del juego vivo (lectura). Pesa: se devuelve resumido. */
export async function snapshotSummary(game = live(), name = '') {
  if (!game) return { ok: false, reason: 'no live game' };
  const m = await import('../game/savegame.js');
  const s = await m.snapshot(game, name);
  const json = JSON.stringify(s);
  return { ok: true, ...validateSnapshotShape(s), bytes: json.length, keys: Object.keys(s) };
}
