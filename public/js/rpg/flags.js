// HITO 1 — flags del modo RPG. Sin dependencias, seguro en Node.
// El núcleo no importa este módulo: solo las páginas lo consultan (?rpg=1).
export const RPG_PREFIX = 'RPG_';
export const RPG_FLAG = 'rpg';

function params() {
  try {
    return new URLSearchParams(globalThis.location?.search || '');
  } catch {
    return new URLSearchParams();
  }
}

/** Activo con ?rpg=1 (cualquier valor salvo 0/false/off/no) o ajuste guardado. */
export function isRpgEnabled() {
  const q = params();
  if (q.has(RPG_FLAG)) return !['0', 'false', 'off', 'no'].includes((q.get(RPG_FLAG) || '').toLowerCase());
  try {
    return globalThis.localStorage?.getItem('swr-rpg') === '1';
  } catch {
    return false;
  }
}

/** Persiste la preferencia (solo navegador). No toca el juego. */
export function setRpgEnabled(on) {
  try {
    globalThis.localStorage?.setItem('swr-rpg', on ? '1' : '0');
  } catch {}
  return !!on;
}
