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
        keys: () => Object.keys(globalThis.localStorage)
      };
    }
  } catch {}
  return {
    get: k => (memFallback.has(k) ? memFallback.get(k) : null),
    set: (k, v) => void memFallback.set(k, v),
    keys: () => [...memFallback.keys()]
  };
};

const slotKey = (ns, slot) => `${ns}:${slot}`;

/** Generic versioned slot (any subsystem: galaxy sim, scenarios...). */
export function saveSlot(ns, version, slot, state, validate, store = defaultStore()) {
  if (!slot) return { ok: false, reason: 'slot required' };
  const doc = { version, savedAt: new Date().toISOString(), ...state };
  const bad = validate(doc);
  if (!bad.ok) return bad;
  const json = JSON.stringify(doc);
  try {
    store.set(slotKey(ns, slot), json);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  return { ok: true, bytes: json.length, savedAt: doc.savedAt };
}

export function loadSlot(ns, slot, validate, store = defaultStore()) {
  let raw = null;
  try {
    raw = store.get(slotKey(ns, slot));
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
  const bad = validate(doc);
  if (!bad.ok) return bad;
  return { ok: true, state: doc };
}

export const listSlots = (ns, store = defaultStore()) => {
  try {
    return store
      .keys()
      .filter(k => k.startsWith(ns + ':'))
      .map(k => k.slice(ns.length + 1));
  } catch {
    return [];
  }
};

const RPG_NS = 'swr-rpg-save';

/** Shape check: version + the RPG blocks HITO 4 persists. */
export function validateRpgSave(s) {
  if (!s || typeof s !== 'object') return { ok: false, reason: 'not an object' };
  if (s.version !== RPG_SAVE_VERSION) return { ok: false, reason: `bad version (want ${RPG_SAVE_VERSION})` };
  for (const k of ['player', 'inventory', 'reputations', 'properties', 'collected']) {
    if (!(k in s)) return { ok: false, reason: `missing ${k}` };
  }
  return { ok: true, version: s.version, savedAt: s.savedAt || null };
}

export const saveRpg = (slot, state, store) => saveSlot(RPG_NS, RPG_SAVE_VERSION, slot, state, validateRpgSave, store);

export const loadRpg = (slot, store) => loadSlot(RPG_NS, slot, validateRpgSave, store);

export const listRpgSlots = (store = defaultStore()) => listSlots(RPG_NS, store);
