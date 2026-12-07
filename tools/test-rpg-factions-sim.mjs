// FASE 4 — integración RPG: jugador, diplomacia y sim con 15 facciones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

for (const f of ['model.js', 'sim.js']) {
  const src = read('js/rpg/galaxy-sim/' + f);
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} stays decoupled: ` + statics.join(','));
}
for (const f of ['faction-integration.js', 'factions.js']) {
  const src = read('js/rpg/' + f);
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} stays decoupled`);
}

const model = await mod('js/rpg/galaxy-sim/model.js');
const sim = await mod('js/rpg/galaxy-sim/sim.js');
const factions = await mod('js/rpg/factions.js');
const integ = await mod('js/rpg/faction-integration.js');

const fixture = () => ({
  planets: [
    { id: 'A1', name: 'A One', credit: 80, x: 0, y: 0, terrain: 'Temperate', groundBase: 2, spaceBase: 2 },
    { id: 'A2', name: 'A Two', credit: 60, x: 10, y: 0, terrain: 'Desert', groundBase: 1, spaceBase: 1 },
    { id: 'B1', name: 'B One', credit: 70, x: 100, y: 0, terrain: 'Snow', groundBase: 2, spaceBase: 2 },
    { id: 'B2', name: 'B Two', credit: 60, x: 110, y: 0, terrain: 'Forest', groundBase: 1, spaceBase: 1 }
  ],
  factions: ['Empire', 'Rebel', 'Underworld']
});

// --- default de 3 intacto para saves viejos y HITO 6 ---
{
  const g = model.createGalaxy(fixture(), 7);
  assert.equal(g.factions.length, 3);
  assert.ok(g.planets.every(p => ['Empire', 'Rebel', 'Underworld'].includes(p.owner)));
  assert.equal(model.relationOf(g, 'Empire', 'Rebel'), 1);
  assert.equal(model.relationOf(g, 'Empire', 'Underworld'), 2);
  assert.deepEqual(g.bases, []);
  assert.ok(g.influence.Empire && g.influence.Rebel);
}

// --- 15 facciones: solo planetarias poseen planetas; redes con influencia ---
{
  const g = model.createGalaxy(fixture(), 7, factions.factionIds());
  assert.equal(g.factions.length, 15);
  const planetOwners = new Set(g.planets.map(p => p.owner));
  for (const o of planetOwners) {
    assert.ok(factions.getFaction(o).capabilities.canOwnPlanets, `${o} may own planets`);
  }
  assert.ok(!planetOwners.has('Hutt'), 'syndicates hold no planets');
  assert.ok(!planetOwners.has('Partisans'), 'insurgents hold no planets');
  assert.ok((g.influence.Hutt?.points || 0) > 0, 'syndicates start with influence');
  assert.ok((g.bases || []).some(b => b.owner === 'Hutt'), 'syndicates start with a base');
  assert.equal(model.relationOf(g, 'Empire', 'Rebel'), 1, 'classic rivalry kept');
  assert.equal(model.relationOf(g, 'Rebel', 'Partisans'), 0, 'catalog allies start allied');
}

// --- jugador registrado y consultable ---
{
  const g = model.createGalaxy(fixture(), 7);
  const pilot = { flags: { faction: 'Hutt' } };
  assert.equal(integ.getPlayerFactionId(pilot), 'Hutt');
  assert.equal(integ.simHasPlayerFaction(g, pilot), false);
  model.ensureFaction(g, 'Hutt');
  assert.equal(integ.simHasPlayerFaction(g, pilot), true);
  const legacy = { flags: { faction: 'Settlers' } };
  assert.equal(integ.getPlayerFactionId(legacy), 'Independent');
  const standing = integ.describePlayerStanding(g, pilot, {});
  assert.ok(standing.ok && standing.faction === 'Hutt' && standing.presence);
  assert.equal(standing.others.length, 14);
}

// --- migración de saves viejos sin redistribuir ---
{
  const g = model.createGalaxy(fixture(), 11);
  sim.tickGalaxy(g, 5);
  const ownersBefore = g.planets.map(p => p.owner).join(',');
  model.migrateSimToCatalog(g);
  model.ensureFaction(g, 'Hutt');
  model.ensureFaction(g, 'Partisans');
  assert.equal(g.planets.map(p => p.owner).join(','), ownersBefore, 'migration never redistributes');
  assert.ok(g.factions.some(f => f.id === 'Hutt'));
  const snap = sim.summarizeGalaxy(g);
  assert.ok(snap.influence && Array.isArray(snap.bases), 'snapshot carries influence');
  const back = sim.restoreGalaxy(JSON.parse(JSON.stringify(snap)));
  assert.ok(back.influence.Hutt, 'influence survives roundtrip');
}

// --- dinámica 100 días: invariantes, guerras/alianzas, eliminaciones posibles ---
{
  const g = model.createGalaxy(fixture(), 5, factions.factionIds());
  sim.tickGalaxy(g, 100);
  for (const p of g.planets) {
    assert.ok(g.factions.some(f => f.id === p.owner), 'no ownerless planets');
    assert.ok((p.fleet || 0) >= 0);
  }
  for (const f of g.factions) assert.ok(f.credits >= 0, `${f.id} no negative treasury`);
  for (const k of Object.keys(g.relations)) {
    const [x, y] = k.split('|');
    assert.equal(g.relations[k], g.relations[y + '|' + x], 'relations symmetric');
  }
  const kinds = new Set(g.log.map(e => e.kind));
  assert.ok(kinds.has('conquest') || kinds.has('repulsed') || kinds.has('raid') || kinds.has('base'), `sim lives: ${[...kinds]}`);
}

// --- reputación inicial coherente con creación ---
{
  const creation = await mod('js/rpg/rpg-core/creation.js');
  const s = creation.buildRpgStart({ name: 'Vex', faction: 'Hutt', profession: 'SCOUT', ship: 'X' });
  assert.equal(s.flags.faction, 'Hutt');
  const fromInteg = integ.startingReputations('Hutt');
  assert.deepEqual(s.reputations, fromInteg, 'creation and integration agree');
  const indep = creation.buildRpgStart({ name: 'Ash', faction: 'Settlers', profession: 'SCOUT', ship: 'X' });
  assert.equal(indep.flags.faction, 'Independent');
  assert.equal(indep.reputations.SETTLERS, 25);
}

console.log('ok test-rpg-factions-sim.mjs');
