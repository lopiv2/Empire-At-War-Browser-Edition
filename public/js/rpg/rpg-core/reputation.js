// HITO 4 - standing with factions, plus a read-only view of the live
// galactic diplomacy (relation() in game/galacticrelation.js: 1 = enemy,
// 0 = allies/self, 2 = neutral, undefined = unset).
// Scores are -100 (hated) .. +100 (revered). Thresholds below are HITO 4
// demo tuning; HITO 7 missions will move them with real consequences.
export const MIN_REP = -100;
export const MAX_REP = 100;

export function createReputations() {
  return {};
}

const clampRep = v => Math.max(MIN_REP, Math.min(MAX_REP, Math.round(v)));

export function adjust(rep, faction, delta) {
  const key = String(faction).toUpperCase();
  rep[key] = clampRep((rep[key] || 0) + delta);
  return rep[key];
}

export const scoreOf = (rep, faction) => rep[String(faction).toUpperCase()] || 0;

export function standingLabel(score) {
  if (score <= -50) return 'hostile';
  if (score < 0) return 'cold';
  if (score === 0) return 'neutral';
  if (score < 50) return 'friendly';
  return 'allied';
}

/** Live treaty state between two galactic factions (honest when unknown). */
export async function factionMood(a, b) {
  try {
    const { relation } = await import('../../game/galacticrelation.js');
    const r = relation(a, b);
    return { relation: r ?? null, label: r === 1 ? 'at-war' : r === 0 ? 'treaty' : r === 2 ? 'neutral' : 'unknown' };
  } catch (e) {
    return { relation: null, label: 'unknown', reason: e.message };
  }
}

export const summarize = rep => Object.entries(rep).map(([faction, score]) => ({ faction, score, standing: standingLabel(score) }));
