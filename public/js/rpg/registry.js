// HITO 1 — registro de tipos propios RPG_*. Namespace separado de db (gamedata.js)
// para no colisionar con los tipos del juego original. Puro, sin dependencias.
import { RPG_PREFIX } from './flags.js';

const types = new Map();

const checkName = name => {
  if (typeof name !== 'string' || !name.startsWith(RPG_PREFIX) || name.length <= RPG_PREFIX.length)
    throw new Error(`rpg type names must start with ${RPG_PREFIX} (got ${JSON.stringify(name)})`);
};

/** Registra un tipo propio. Re-registrar el mismo def es idempotente; cambiarlo lanza. */
export function registerRpgType(name, def = {}) {
  checkName(name);
  const key = name.toUpperCase();
  const had = types.get(key);
  if (had) {
    if (JSON.stringify(had.def) !== JSON.stringify(def)) throw new Error(`rpg type already registered with another def: ${name}`);
    return had;
  }
  const entry = { name: key, def };
  types.set(key, entry);
  return entry;
}

export const getRpgType = name => types.get(String(name || '').toUpperCase()) || null;
export const hasRpgType = name => types.has(String(name || '').toUpperCase());
export const listRpgTypes = () => [...types.values()].map(t => t.name);
export const isRpgType = name =>
  String(name || '')
    .toUpperCase()
    .startsWith(RPG_PREFIX);
/** Solo para tests. */
export const clearRpgTypes = () => types.clear();
