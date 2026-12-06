// HITO 8 slice 2 - battle link: real skirmish battles from bounty contracts.
//
// A bounty deploys the player to a real play.html battle (land skirmish) and
// the battle reports its outcome back through localStorage, so explore can
// resolve the contract on return. All functions are pure over an injected
// storage-like object ({getItem,setItem,removeItem}) and URL strings: no DOM,
// no game imports, fully testable in Node.
export const BOUNTY_BATTLE = {
  mode: 'land',
  map: 'TATOOINE',
  faction: 'Rebel',
  enemy: 'Empire'
};

export const outcomeKey = id => `swr-rpg-battle:${id}`;

const ID_RE = /^M-\d+-\d+-[A-Z0-9_]+$/;

/** play.html URL that fights the bounty, then links back to explore. */
export function buildBattleUrl(mission, returnUrl) {
  const o = mission.objective || {};
  const q = new URLSearchParams({
    mode: o.mode || BOUNTY_BATTLE.mode,
    map: o.map || BOUNTY_BATTLE.map,
    faction: o.faction || BOUNTY_BATTLE.faction,
    enemy: o.enemy || BOUNTY_BATTLE.enemy,
    rpgMission: mission.id,
    rpgReturn: returnUrl
  });
  return `play.html?${q.toString()}`;
}

/** Extract { missionId, returnUrl } from a play.html query string. Null when absent/invalid. */
export function parseBattleParams(search) {
  let q;
  try {
    q = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  } catch {
    return null;
  }
  const missionId = q.get('rpgMission') || '';
  const returnUrl = q.get('rpgReturn') || '';
  if (!ID_RE.test(missionId)) return null;
  // Same-app return only: the explore page that launched the battle.
  if (!returnUrl.startsWith('rpg.html?')) return null;
  return { missionId, returnUrl };
}

/** Record a finished battle so explore can resolve the contract on return. */
export function writeOutcome(store, id, won, extra = {}) {
  if (!ID_RE.test(id)) return false;
  try {
    store.setItem(outcomeKey(id), JSON.stringify({ id, won: !!won, when: Date.now(), ...extra }));
    return true;
  } catch {
    return false;
  }
}

/** Read a pending outcome without consuming it. Null when absent/invalid. */
export function readOutcome(store, id) {
  let raw = null;
  try {
    raw = store.getItem(outcomeKey(id));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    if (!o || o.id !== id || typeof o.won !== 'boolean') return null;
    return o;
  } catch {
    return null;
  }
}

/** Read and remove a pending outcome (one-shot resolution). */
export function consumeOutcome(store, id) {
  const o = readOutcome(store, id);
  if (!o) return null;
  try {
    store.removeItem(outcomeKey(id));
  } catch {}
  return o;
}
