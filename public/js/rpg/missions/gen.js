// HITO 7 - procedural offer generation from live state.
//
// Offers are deterministic for (seed, day, giver): the same universe on the
// same day makes the same board, so saves stay consistent without storing
// the offers themselves — only accepted missions persist (see tracker.js).
// Coherence comes from real inputs: player level/standing, active wars
// (galaxy sim), station deficits (economy sim).
import { TEMPLATES, blockedBy } from './templates.js';

function rng32(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {object} ctx { seed, day, side (world units), giver ('SORA'|'KELL'),
 *   level, repScore: fn(faction)->number, atWar: bool, deficits: string[] }
 * @param {number} count offers to deal (playable only; locked shown by UI)
 */
export function generateOffers(ctx, count = 3) {
  const rand = rng32((ctx.seed >>> 0) * 31 + (ctx.day | 0) * 101 + ctx.giver.length * 7 + 13);
  const pool = TEMPLATES.filter(t => t.giver === ctx.giver && !blockedBy(t) && safeEligible(t, ctx));
  const offers = [];
  const used = new Set();
  let guard = 0;
  while (offers.length < count && guard++ < 20 && pool.length) {
    const tpl = pool[Math.floor(rand() * pool.length)];
    if (used.has(tpl.id) && pool.length > 1) continue;
    used.add(tpl.id);
    const n = Math.floor(rand() * 100);
    const made = tpl.make(api(ctx), n);
    const scale = 1 + 0.25 * (ctx.level - 1);
    offers.push({
      id: `M-${ctx.seed}-${ctx.day}-${tpl.id}`,
      kind: tpl.kind,
      giver: tpl.giver,
      title: made.title,
      text: made.text,
      objective: made.objective,
      reward: {
        credits: Math.round(made.reward.credits * scale),
        rep: made.reward.rep,
        xp: Math.round(made.reward.xp * scale)
      },
      expiresDay: null,
      status: 'offered'
    });
  }
  return offers;
}

/** Locked templates for the board (shown greyed out, never playable). */
export function lockedOffers(giver) {
  return TEMPLATES.filter(t => t.giver === giver && blockedBy(t)).map(t => ({
    id: `LOCKED-${t.id}`,
    kind: t.kind,
    giver: t.giver,
    title: t.id.charAt(0) + t.id.slice(1).toLowerCase().replace(/_/g, ' '),
    locked: blockedBy(t),
    status: 'locked'
  }));
}

function safeEligible(tpl, ctx) {
  try {
    return !!tpl.eligible(ctx);
  } catch {
    return false;
  }
}

/** POI spots inside the map, deterministic per (n, label). */
function api(ctx) {
  return {
    ...ctx,
    poi: (n, label) => {
      const r = rng32((ctx.seed >>> 0) * 131 + n * 17 + label.length);
      const m = Math.max(200, ctx.side * 0.5 - 100);
      const cx = ctx.side / 2,
        cy = ctx.side / 2;
      const ang = r() * Math.PI * 2,
        rad = 150 + r() * (m - 150);
      return {
        x: Math.round(Math.min(ctx.side, Math.max(0, cx + Math.cos(ang) * rad))),
        y: Math.round(Math.min(ctx.side, Math.max(0, cy + Math.sin(ang) * rad))),
        label: `${label} ${String.fromCharCode(65 + (n % 26))}`
      };
    }
  };
}
