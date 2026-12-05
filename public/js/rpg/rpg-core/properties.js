// HITO 4 - deeds: ships and installations the player owns.
// Entries are plain references ({kind, type, where}) so they stay valid
// across saves; live objects are resolved by the mode that owns them
// (HITO 6 fleets, HITO 5 stations). Pure, unit-testable.
export const DEED_KINDS = ['ship', 'installation'];

let nextId = 1;

export function createDeeds() {
  return [];
}

export function grant(deeds, { kind, type, where = null }) {
  if (!DEED_KINDS.includes(kind)) throw new Error(`bad deed kind ${JSON.stringify(kind)}`);
  if (!type) throw new Error('deed needs a type');
  const deed = { id: `deed-${nextId++}`, kind, type: String(type), where, acquired: new Date().toISOString() };
  deeds.push(deed);
  return deed;
}

/** Removes by id; false when unknown. */
export function revoke(deeds, id) {
  const i = deeds.findIndex(d => d.id === id);
  if (i < 0) return false;
  deeds.splice(i, 1);
  return true;
}

export const listByKind = (deeds, kind) => deeds.filter(d => d.kind === kind);

/** Plain snapshot for saves (no live references). */
export const summarize = deeds => deeds.map(d => ({ ...d }));
