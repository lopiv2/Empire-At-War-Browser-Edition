// HITO 4 - player avatar state: identity, progression, vitals, credits.
// Pure data + rules, no engine imports: the explore walker (world.js) and,
// later, Shooter/space bindings read and write through these functions.
// Numbers below are HITO 4 demo tuning, documented, not vanilla data.
export const XP_PER_LEVEL = 1000;
export const MAX_LEVEL = 20;

export function createPlayer({ name = 'Pilot', credits = 100 } = {}) {
  return {
    name: String(name).slice(0, 24),
    level: 1,
    xp: 0,
    health: 100,
    maxHealth: 100,
    energy: 100,
    maxEnergy: 100,
    credits: Math.max(0, Math.floor(credits))
  };
}

/** XP needed to go from `level` to level+1. */
export const xpForLevel = level => level * XP_PER_LEVEL;

/** Adds XP, applying level-ups. Returns the number of levels gained. */
export function gainXp(p, amount) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  p.xp += Math.floor(amount);
  let gained = 0;
  while (p.level < MAX_LEVEL && p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level++;
    p.maxHealth += 10;
    p.maxEnergy += 5;
    p.health = p.maxHealth;
    p.energy = p.maxEnergy;
    gained++;
  }
  return gained;
}

export function damage(p, amount) {
  p.health = Math.max(0, p.health - Math.max(0, amount));
  return p.health;
}

export function heal(p, amount) {
  p.health = Math.min(p.maxHealth, p.health + Math.max(0, amount));
  return p.health;
}

export function spendEnergy(p, amount) {
  if (p.energy < amount) return false;
  p.energy -= amount;
  return true;
}

export function restoreEnergy(p, amount) {
  p.energy = Math.min(p.maxEnergy, p.energy + Math.max(0, amount));
  return p.energy;
}

export function addCredits(p, amount) {
  p.credits = Math.max(0, p.credits + Math.floor(amount));
  return p.credits;
}

/** Returns false (no partial spend) when funds are short. */
export function spendCredits(p, amount) {
  const cost = Math.floor(amount);
  if (cost <= 0) return true;
  if (p.credits < cost) return false;
  p.credits -= cost;
  return true;
}

/** Plain snapshot for saves and HUD (no live references). */
export function summarize(p) {
  return {
    name: p.name,
    level: p.level,
    xp: p.xp,
    xpNext: p.level < MAX_LEVEL ? xpForLevel(p.level) : null,
    health: p.health,
    maxHealth: p.maxHealth,
    energy: p.energy,
    maxEnergy: p.maxEnergy,
    credits: p.credits
  };
}
