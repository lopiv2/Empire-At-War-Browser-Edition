// HITO 9 - voyage battle link: tactical boarding combat on interception.
//
// Reuses the slice-2 loop (missions/battle-link.js + main.js gameOver hook):
// the battle URL carries rpgMission/rpgReturn, the battle reports won/defeat
// through localStorage, and the map consumes the outcome on return.
// Pure over injected storage + URL strings: no DOM, no game imports.
import { buildBattleUrl, outcomeKey, readOutcome, consumeOutcome } from './battle-link.js';

export const VOYAGE_MAP = 'KUAT'; // arena de reserva si el planeta no tiene mapa
export const VOYAGE_SALVAGE = 40;
export const VOYAGE_CREDITS = 2500; // sin uso en duelo (instant lleva 0); se conserva por compat

/**
 * Duelo 1 contra 1 (?duel): las naves exactas, sin flotas. main.js las genera
 * con placeInstantBattle (sin estaciones, créditos 0) y la IA enemiga las vuela
 * con su lógica real de combate. map es best-effort como antes.
 */
export function buildDuelUrl({ missionId, ship, eship, faction, enemy, map = VOYAGE_MAP, returnUrl }) {
  const q = new URLSearchParams({
    duel: '',
    ship: ship || '',
    eship: eship || '',
    faction: battleFaction(faction),
    enemy,
    map,
    rpgMission: missionId,
    rpgReturn: returnUrl
  });
  return `play.html?${q.toString()}`;
}

export const voyageId = (seed, day, leg) => `M-${seed >>> 0}-${day >>> 0}-VOY${leg >>> 0}`;
const intentKey = id => `swr-rpg-voyage:${id}`;

/**
 * Space battle URL for the interception. `map` is best-effort: main.js picks
 * the quick-space map containing that name and otherwise keeps its default,
 * so passing the planet name fights over that world when it has a map.
 * credits keeps it a patrol clash instead of a full fleet battle.
 */
export function buildVoyageBattleUrl({ missionId, faction, enemy, map = VOYAGE_MAP, credits = VOYAGE_CREDITS, returnUrl }) {
  const url = buildBattleUrl(
    { id: missionId, objective: { type: 'intercept', mode: 'space', map, faction: battleFaction(faction), enemy } },
    returnUrl
  );
  const extra = `&credits=${credits >>> 0}`;
  // Sin autostart play.html se queda en el menú (las land entran directas,
  // las espaciales no). La slice 2 no lo necesita; el abordaje sí.
  const withAuto = url.includes('autostart') ? url : `${url}&autostart`;
  return withAuto.includes('credits=') ? withAuto : withAuto + extra;
}

// Los colonos vuelan excedente rebelde: en batalla usan Rebel (igual que
// en la creación). El resto pasa tal cual; main.js resuelve el fallback.
export const battleFaction = f => (String(f || '').toUpperCase() === 'SETTLERS' ? 'Rebel' : f);

export { outcomeKey, readOutcome, consumeOutcome };

export function saveIntent(store, intent) {
  if (!intent || !intent.missionId) return false;
  try {
    store.setItem(intentKey(intent.missionId), JSON.stringify(intent));
    return true;
  } catch {
    return false;
  }
}

export function loadIntent(store, missionId) {
  let raw = null;
  try {
    raw = store.getItem(intentKey(missionId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    if (!o || o.missionId !== missionId) return null;
    return o;
  } catch {
    return null;
  }
}

export function clearIntent(store, missionId) {
  try {
    store.removeItem(intentKey(missionId));
  } catch {}
}

/**
 * Apply a consumed battle outcome to the suspended leg. Pure: mutates pilot.
 * won => leg cleared + salvage, caller advances; lost => hull hit + abort.
 */
export function applyVoyageOutcome(pilot, won) {
  pilot.player ||= { credits: 0, health: 100, maxHealth: 100 };
  if (won) {
    pilot.player.credits = (pilot.player.credits || 0) + VOYAGE_SALVAGE;
    return { won: true, note: `Abordaje exitoso: patrulla destruida (botín +${VOYAGE_SALVAGE} créditos)` };
  }
  pilot.player.health = Math.max(0, (pilot.player.health ?? 100) - 30);
  const dead = pilot.player.health <= 0;
  return { won: false, aborted: true, note: dead ? 'Abordaje fallido: nave inutilizada, viaje abortado' : 'Abordaje fallido: te repliegas al punto de partida (−30 casco)' };
}
