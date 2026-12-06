// HITO 8 - mission templates (slice 1: ASSAULT playable on foot).
//
// Single-objective contracts; multi-stage chains come later in HITO 8.
// ASSAULT is the first combat contract: storm the raider camp on foot and the
// Post gets real economic relief (see clearRaiders in economy/simulation.js).
// ESCORT still needs inter-planet travel and BOUNTY_HUNT needs real
// space/ground battles: those stay locked, never fake playable content.
// Each template declares capability gates (travel/combat do not exist yet:
// those offers show as locked, never as fake playable content) plus an
// eligibility predicate over live state (level, standing, wars, deficits).
// Rewards scale with level; text is assembled from real state.
export const LOCKED = {
  travel: 'requires inter-planet travel (HITO 8)',
  combat: 'requires space/ground combat (HITO 8)'
};

const standingRank = s => (s <= -50 ? 0 : s < 0 ? 1 : s === 0 ? 2 : s < 50 ? 3 : 4);

export const TEMPLATES = [
  {
    id: 'GATHER_ORE',
    kind: 'deliver',
    giver: 'SORA',
    needs: {},
    eligible: () => true,
    make: (ctx, n) => ({
      title: `Scrap run: ${3 + (n % 3)} raw ore`,
      text: `SORA needs ore for the post still. Bring it in, get paid.`,
      objective: { type: 'deliver', item: 'RPG_ITEM_ORE', qty: 3 + (n % 3), to: 'SORA' },
      reward: { credits: 90, rep: { SETTLERS: 3 }, xp: 25 }
    })
  },
  {
    id: 'GATHER_SCRAP',
    kind: 'deliver',
    giver: 'SORA',
    needs: {},
    eligible: ctx => ctx.repScore('SETTLERS') >= 0,
    make: (ctx, n) => ({
      title: `Salvage sweep: ${2 + (n % 2)} scrap`,
      text: `Wrecks never sleep out there. Haul scrap and SORA pays per kilo.`,
      objective: { type: 'deliver', item: 'RPG_ITEM_SCRAP', qty: 2 + (n % 2), to: 'SORA' },
      reward: { credits: 60, rep: { SETTLERS: 2 }, xp: 20 }
    })
  },
  {
    id: 'COURIER_CACHE',
    kind: 'courier',
    giver: 'KELL',
    needs: {},
    eligible: ctx => ctx.level >= 2,
    make: (ctx, n) => {
      const spot = ctx.poi(n, 'dead drop');
      return {
        title: `Dead drop: ${spot.label}`,
        text: `KELL lost a supply cache out there. Grab it and bring it back.`,
        objective: { type: 'courier', item: 'RPG_ITEM_RATION', qty: 1, x: spot.x, y: spot.y, label: spot.label, to: 'KELL' },
        reward: { credits: 70, rep: { SETTLERS: 4 }, xp: 35 }
      };
    }
  },
  {
    id: 'PATROL',
    kind: 'visit',
    giver: 'KELL',
    needs: {},
    eligible: ctx => ctx.level >= 2 && ctx.repScore('SETTLERS') >= 0,
    make: (ctx, n) => {
      const spots = [ctx.poi(n * 3, 'ridge'), ctx.poi(n * 3 + 1, 'flats'), ctx.poi(n * 3 + 2, 'ruins')];
      return {
        title: `Perimeter walk (${spots.length} waypoints)`,
        text: `Walk the perimeter KELL marks. Eyes open, boots moving.`,
        objective: { type: 'visit', spots: spots.map(s => ({ x: s.x, y: s.y, label: s.label, done: false })) },
        reward: { credits: 80, rep: { SETTLERS: 5 }, xp: 40 }
      };
    }
  },
  {
    id: 'PROFIT',
    kind: 'profit',
    giver: 'SORA',
    needs: {},
    eligible: ctx => standingRank(ctx.repScore('SETTLERS')) >= 2,
    make: (ctx, n) => ({
      title: `Turn a profit: earn ${120 + n * 10}c trading`,
      text: `Buy low, sell high. SORA wants to see you can move goods.`,
      objective: { type: 'profit', amount: 120 + n * 10, earned: 0 },
      reward: { credits: 60, rep: { SETTLERS: 3 }, xp: 30 }
    })
  },
  {
    id: 'WAR_EFFORT',
    kind: 'deliver',
    giver: 'KELL',
    needs: {},
    eligible: ctx => ctx.atWar && ctx.level >= 2,
    make: (ctx, n) => ({
      title: `War effort: ${5 + (n % 3)} ore for the line`,
      text: `While the sky burns, the ground still needs metal. Priority rate.`,
      objective: { type: 'deliver', item: 'RPG_ITEM_ORE', qty: 5 + (n % 3), to: 'KELL' },
      reward: { credits: 150, rep: { SETTLERS: 8 }, xp: 60 }
    })
  },
  {
    id: 'ASSAULT',
    kind: 'assault',
    giver: 'KELL',
    needs: {},
    eligible: ctx => ctx.level >= 2,
    make: (ctx, n) => {
      const spot = ctx.poi(n * 5 + 1, 'camp');
      return {
        title: `Raider camp: ${spot.label}`,
        text: `Raiders are bleeding the Post dry. Storm their camp and KELL pays combat rates.`,
        objective: { type: 'assault', spots: [{ x: spot.x, y: spot.y, label: spot.label, done: false }], camp: spot.label },
        reward: { credits: 110, rep: { SETTLERS: 6 }, xp: 50 }
      };
    }
  },
  {
    id: 'ESCORT',
    kind: 'escort',
    giver: 'SORA',
    needs: { travel: true },
    eligible: () => true,
    make: () => ({ title: 'Escort (locked)', text: '', objective: null, reward: null })
  },
  {
    id: 'BOUNTY_HUNT',
    kind: 'bounty',
    giver: 'KELL',
    needs: {},
    eligible: ctx => ctx.level >= 3,
    make: (ctx, n) => {
      const spot = ctx.poi(n * 7 + 2, 'hideout');
      const target = `Vex-${String.fromCharCode(65 + (n % 26))}`;
      return {
        title: `Bounty: ${target} at ${spot.label}`,
        text: `A raider lieutenant with an Imperial purse. Muster at the hideout, then deploy to a real battle from the contracts board — win and KELL pays.`,
        objective: {
          type: 'bounty',
          target,
          spots: [{ x: spot.x, y: spot.y, label: spot.label, done: false }],
          mode: 'land',
          map: 'TATOOINE',
          faction: 'Rebel',
          enemy: 'Empire'
        },
        reward: { credits: 170, rep: { SETTLERS: 9 }, xp: 90 }
      };
    }
  }
];

/** Why an offer cannot be taken yet (null = playable now). */
export function blockedBy(tpl) {
  if (tpl.needs?.travel) return LOCKED.travel;
  if (tpl.needs?.combat) return LOCKED.combat;
  return null;
}
