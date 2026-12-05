// HITO 4 - versioned RPG saves (player + world consequences).
//
// Browser localStorage by default; an injected key/value store keeps this
// unit-testable in Node. Galactic saves stay in savegame.js (.swrsave);
// this file only persists the RPG layer (HITO 6 merges both).
export const RPG_SAVE_VERSION = 1;

const memFallback = new Map();
const defaultStore = () => {
  try {
    if (globalThis.localStorage) {
      return {
        get: k => globalThis.localStorage.getItem(k),
        set: (k, v) => globalThis.localStorage.setItem(k, v),
        keys: () => Object.keys(globalThis.localStorage).filter(k => k.startsWith('swr-rpg-save:'))
      };
    }
  } catch {}
  return {
    get: k => (memFallback.has(k) ? memFallback.get(k) : null),
    set: (k, v) => void memFallback.set(k, v),
    keys: () => [...memFallback.keys()]
  };
};

const slotKey = slot => `swr-rpg-save:${slot}`;

/** Shape check: version + the RPG blocks HITO 4 persists. */
export function validateRpgSave(s) {
  if (!s || typeof s !== 'object') return { ok: false, reason: 'not an object' };
  if (s.version !== RPG_SAVE_VERSION) return { ok: false, reason: `bad version (want ${RPG_SAVE_VERSION})` };
  for (const k of ['player', 'inventory', 'reputations', 'properties', 'collected']) {
    if (!(k in s)) return { ok: false, reason: `missing ${k}` };
  }
  return { ok: true, version: s.version, savedAt: s.savedAt || null };
}

export function saveRpg(slot, state, store = defaultStore()) {
  if (!slot) return { ok: false, reason: 'slot required' };
  const doc = { version: RPG_SAVE_VERSION, savedAt: new Date().toISOString(), ...state };
  const bad = validateRpgSave(doc);
  if (!bad.ok) return bad;
  const json = JSON.stringify(doc);
  try {
    store.set(slotKey(slot), json);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  return { ok: true, bytes: json.length, savedAt: doc.savedAt };
}

export function loadRpg(slot, store = defaultStore()) {
  let raw = null;
  try {
    raw = store.get(slotKey(slot));
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  if (raw == null) return { ok: false, reason: 'empty slot' };
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'corrupt save' };
  }
  const bad = validateRpgSave(doc);
  if (!bad.ok) return bad;
  return { ok: true, state: doc };
}

export const listRpgSlots = (store = defaultStore()) => {
  try {
    return store.keys().map(k => k.replace('swr-rpg-save:', ''));
  } catch {
    return [];
  }
};
