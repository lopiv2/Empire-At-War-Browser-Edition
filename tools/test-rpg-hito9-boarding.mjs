// HITO 9 - boarding combat on interception (tactical battle link, pure).
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const vb = await mod('js/rpg/missions/voyage-battle.js');
const link = await mod('js/rpg/missions/battle-link.js');
const voyage = await mod('js/rpg/rpg-core/voyage.js');

const memStore = () => {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: k => void m.delete(k)
  };
};

// --- id fits the main.js gameOver hook ---
{
  const id = vb.voyageId(7, 800, 3);
  assert.match(id, /^M-\d+-\d+-[A-Z0-9_]+$/, 'main.js reports this outcome');
}

// --- duel url: exact ships, round-trips through battle-link parsing ---
{
  const missionId = vb.voyageId(7, 800, 0);
  const ret = 'rpg.html?galaxy=3d&faction=Rebel&resume=' + missionId;
  const url = vb.buildDuelUrl({ missionId, ship: 'X-WING', eship: 'TIE_FIGHTER', faction: 'Rebel', enemy: 'Empire', returnUrl: ret });
  assert.ok(url.startsWith('play.html?'), 'deploys to the battle page');
  for (const token of [`rpgMission=${missionId}`, 'ship=X-WING', 'eship=TIE_FIGHTER', 'faction=Rebel', 'enemy=Empire', 'duel']) {
    assert.ok(url.includes(token), `duel url carries ${token}`);
  }
  const parsed = link.parseBattleParams(url.slice(url.indexOf('?')));
  assert.deepEqual(parsed, { missionId, returnUrl: ret });
  // best-effort: la intercepción pide el mapa del planeta en vez de la arena
  const near = vb.buildDuelUrl({ missionId, ship: 'X-WING', eship: 'TIE_FIGHTER', faction: 'Rebel', enemy: 'Empire', map: 'Dathomir', returnUrl: ret });
  assert.ok(near.includes('map=Dathomir'), 'duel over the intercepted world when it has a map');
}

// --- intent suspend/resume is one-shot and storage-backed ---
{
  const store = memStore();
  const intent = { missionId: vb.voyageId(7, 800, 1), from: 3, to: 9, legIndex: 1, faction: 'Rebel', enemy: 'Empire', pilotSlot: 'explore' };
  assert.ok(vb.saveIntent(store, intent));
  assert.deepEqual(vb.loadIntent(store, intent.missionId), intent);
  vb.clearIntent(store, intent.missionId);
  assert.equal(vb.loadIntent(store, intent.missionId), null);
  assert.equal(vb.saveIntent(store, null), false);
}

// --- outcome application is pure and honest ---
{
  const p = { player: { credits: 100, health: 100, maxHealth: 100 } };
  const w = vb.applyVoyageOutcome(p, true);
  assert.equal(w.won, true);
  assert.equal(p.player.credits, 100 + vb.VOYAGE_SALVAGE);
  const q = { player: { credits: 10, health: 100, maxHealth: 100 } };
  const l = vb.applyVoyageOutcome(q, false);
  assert.equal(l.aborted, true);
  assert.equal(q.player.health, 70);
  const dead = { player: { credits: 0, health: 20, maxHealth: 100 } };
  const d = vb.applyVoyageOutcome(dead, false);
  assert.equal(dead.player.health, 0);
  assert.match(d.note, /inutilizada/);
}

// --- fight-class events offer boarding instead of silent auto-resolve ---
{
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const fake = (() => { let s = i + 1; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
    const ev = voyage.rollLegEvent({ rand: fake, legDanger: true, destDanger: false });
    seen.add(ev.kind);
    if (ev.kind === 'intercept-fight' || ev.kind === 'pirates') assert.equal(ev.boardable, true, `${ev.kind} offers boarding`);
  }
  assert.ok(seen.has('intercept-fight'), 'fight events exist in the sample');
}

// --- outcome records flow through the shared battle-link store ---
{
  const store = memStore();
  const id = vb.voyageId(7, 800, 2);
  assert.ok(link.writeOutcome(store, id, true));
  assert.equal(vb.readOutcome(store, id).won, true);
  assert.equal(vb.consumeOutcome(store, id).won, true);
  assert.equal(vb.readOutcome(store, id), null, 'one-shot');
}

// no game/ imports: link modules stay usable from rpg + Node
{
  const fs = await import('node:fs');
  for (const f of ['js/rpg/missions/voyage-battle.js']) {
    const src = fs.readFileSync(path.join(pub, f), 'utf8');
    const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
    assert.ok(statics.every(s => !s.includes('game/')), `${f} never imports game/: ` + statics.join(','));
  }
  const main = fs.readFileSync(path.join(pub, 'js/main.js'), 'utf8');
  assert.ok(main.includes("has('duel')"), 'duel branch exists at boot level');
  assert.ok(main.includes('Return to the galaxy map'), 'duel auto-return link kept');
  assert.ok(main.includes('setup.instant?.duel'), 'duel-only behavior gated');
}

console.log('ok test-rpg-hito9-boarding.mjs');
