// HITO 7 - mission tracking: accept, progress, complete, abandon.
//
 // Los contratos aceptados no caducan: se quedan en curso hasta
 // entregarlos o abandonarlos (petición de diseño).
// Progress is event-driven (pickup/trade/visit notes from the world) so the
// same tracker works in explore today and in battles tomorrow. Rewards apply
// through the real player/inventory/reputation functions — never invented.
export function createBoard() {
  return { active: [], done: [] };
}

export function acceptOffered(board, offer) {
  if (board.active.some(m => m.id === offer.id)) return offer;
  const m = { ...offer, status: 'active', progress: {} };
  board.active.push(m);
  return m;
}

export function abandon(board, id) {
  const i = board.active.findIndex(m => m.id === id);
  if (i < 0) return false;
  const [m] = board.active.splice(i, 1);
  m.status = 'abandoned';
  board.done.push(m);
  return true;
}

const finish = (board, m, status) => {
  const i = board.active.indexOf(m);
  if (i >= 0) board.active.splice(i, 1);
  m.status = status;
  board.done.push(m);
  return m;
};

/** Apply credits/rep/XP through the real RPG functions. Returns summary. */
export function grantReward(m, player, playerApi, reps, repApi) {
  const out = { credits: 0, xp: 0, leveled: 0 };
  if (m.reward.credits) {
    playerApi.addCredits(player, m.reward.credits);
    out.credits = m.reward.credits;
  }
  if (m.reward.xp) {
    out.leveled = playerApi.gainXp(player, m.reward.xp);
    out.xp = m.reward.xp;
  }
  for (const [f, d] of Object.entries(m.reward.rep || {})) repApi.adjust(reps, f, d);
  return out;
}

const VISIT_RADIUS = 60; // world units

export function noteVisit(board, x, y) {
  const completed = [];
  for (const m of [...board.active]) {
    const o = m.objective;
    if (!o || (o.type !== 'visit' && o.type !== 'assault' && o.type !== 'bounty')) continue;
    let changed = false;
    for (const s of o.spots || []) {
      if (!s.done && Math.hypot(s.x - x, s.y - y) < VISIT_RADIUS) {
        s.done = true;
        changed = true;
      }
    }
    // Bounties never auto-complete on arrival: the real battle decides.
    if (changed && o.type !== 'bounty' && (o.spots || []).every(s => s.done)) completed.push(m);
  }
  return completed;
}

/** Courier pickups: flags the cache as secured (turn-in happens at the NPC). */export function noteCourier(board, x, y) {
  const grabbed = [];
  for (const m of [...board.active]) {
    const o = m.objective;
    if (!o || o.type !== 'courier' || o.pickedUp) continue;
    if (Math.hypot(o.x - x, o.y - y) < VISIT_RADIUS) {
      o.pickedUp = true;
      grabbed.push(m);
    }
  }
  return grabbed;
}

export const noteTrade = (board, total) => {
  const completed = [];
  for (const m of [...board.active]) {
    const o = m.objective;
    if (o?.type === 'profit') {
      o.earned = (o.earned || 0) + total;
      if (o.earned >= o.amount) completed.push(m);
    }
  }
  return completed;
};

export const notePickup = (board, item, qty) => {
  const completed = [];
  for (const m of [...board.active]) {
    const o = m.objective;
    if (o?.type === 'pickup' && o.item === item) {
      o.have = (o.have || 0) + qty;
      if (o.have >= o.qty) completed.push(m);
    }
  }
  return completed;
};

/** Deliver check (called when talking to the recipient with a full bag). */
export function readyToTurnIn(m, countFn) {
  const o = m.objective;
  if (!o) return false;
  if (o.type === 'deliver') return countFn(o.item) >= o.qty;
  if (o.type === 'courier') return !!o.pickedUp;
  if (o.type === 'assault') return m.status === 'active' && (o.spots || []).every(s => s.done);
  if (o.type === 'bounty') return m.status === 'active' && (o.spots || []).every(s => s.done) && !!o.battleWon;
  return (
    m.status === 'active' && (o.type === 'visit' ? o.spots.every(s => s.done) : o.type === 'profit' ? (o.earned || 0) >= o.amount : false)
  );
}

export function completeMission(board, m) {
  return finish(board, m, 'done');
}

export function expireMissions(board, day) {
  // Sin caducidad: los contratos aceptados nunca expiran.
  // Se conserva por compatibilidad con saves antiguos (que traen expiresDay),
  // pero siempre devuelve vacío y no mueve nada a done.
  return [];
}
