// HITO 8 slice 3 (Galaxy mode) - professions: starting bonuses for new pilots.
// Pure data + rules, no engine imports: the creation overlay applies these to
// a fresh player (and starting rep); the explore walker only reads the result.
export const PROFESSIONS = [
  {
    id: 'SCOUT',
    name: 'Scout',
    desc: 'Long-range surveyor: +30 max energy for sprinting and jumping.',
    apply: p => {
      p.maxEnergy += 30;
      p.energy = p.maxEnergy;
      return { energy: 30 };
    }
  },
  {
    id: 'MERCENARY',
    name: 'Mercenary',
    desc: 'Hired gun: +30 max health, ready for camp assaults and bounties.',
    apply: p => {
      p.maxHealth += 30;
      p.health = p.maxHealth;
      return { health: 30 };
    }
  },
  {
    id: 'TRADER',
    name: 'Trader',
    desc: 'Market runner: +200 starting credits and +10 Settlers standing.',
    rep: { SETTLERS: 10 },
    apply: p => {
      p.credits = Math.max(0, p.credits + 200);
      return { credits: 200 };
    }
  }
];

export const professionIds = () => PROFESSIONS.map(p => p.id);

export const professionOf = id => PROFESSIONS.find(p => p.id === String(id).toUpperCase());

/** Apply a profession to a fresh player (+ optional reps object). Returns what changed. */
export function applyProfession(player, professionId, reps = null) {
  const prof = professionOf(professionId);
  if (!prof) throw new Error(`unknown profession ${JSON.stringify(professionId)}`);
  const out = prof.apply(player) || {};
  if (reps && prof.rep) for (const [f, d] of Object.entries(prof.rep)) reps[f] = (reps[f] || 0) + d;
  return { id: prof.id, ...out };
}
