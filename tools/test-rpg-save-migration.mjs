// FASE 5 — guardado y carga: facción, reputación y migración segura.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

for (const f of ['persist.js', 'creation.js']) {
  const src = read('js/rpg/rpg-core/' + f);
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} stays decoupled`);
}

const persist = await mod('js/rpg/rpg-core/persist.js');
const creation = await mod('js/rpg/rpg-core/creation.js');
const model = await mod('js/rpg/galaxy-sim/model.js');
const sim = await mod('js/rpg/galaxy-sim/sim.js');
const factions = await mod('js/rpg/factions.js');

const storeFor = () => {
  const backing = new Map();
  return {
    store: {
      get: k => (backing.has(k) ? backing.get(k) : null),
      set: (k, v) => void backing.set(k, v),
      keys: () => [...backing.keys()]
    },
    backing
  };
};

// --- v2 guarda facción, identidad, reputación y posición ---
{
  const { store } = storeFor();
  const s = creation.buildRpgStart({ name: 'Vex', faction: 'Hutt', profession: 'SCOUT', ship: 'SKIPRAY' });
  assert.equal(s.flags.faction, 'Hutt');
  assert.equal(s.flags.factionCatalogVersion, 1);
  const r = persist.saveRpg('explore', s, store);
  assert.ok(r.ok, 'v2 saves');
  const back = persist.loadSlot('swr-rpg-save', 'explore', persist.validateRpgSave, store);
  assert.ok(back.ok && back.state.version === 2, 'roundtrip is v2');
  assert.equal(back.state.flags.faction, 'Hutt');
  assert.equal(back.state.player.name, 'Vex');
  assert.equal(back.state.seed, 7);
}

// --- v1 legacy carga y migra sin perder progreso ---
{
  const { store, backing } = storeFor();
  const old = {
    version: 1,
    seed: 7,
    biome: 'arid',
    player: { name: 'Ash', level: 2, xp: 10, health: 90, maxHealth: 110, energy: 80, maxEnergy: 100, credits: 250 },
    inventory: { items: {} },
    reputations: { SETTLERS: 25 },
    properties: [{ id: 'deed-1', kind: 'ship', type: 'X-WING', where: 'hangar' }],
    collected: ['p1'],
    flags: { faction: 'Settlers', profession: 'SCOUT', ship: 'X-WING' },
    missions: { active: [], done: [] }
  };
  backing.set('swr-rpg-save:explore', JSON.stringify({ ...old, savedAt: new Date().toISOString() }));
  const loaded = persist.loadRpg('explore', store);
  assert.ok(loaded.ok, 'v1 still loads (no invalida)');
  assert.equal(loaded.state.flags.faction, 'Settlers');
  const mig = persist.migrateRpgSave(loaded.state);
  assert.equal(mig.version, 2);
  assert.equal(mig.flags.faction, 'Independent', 'Settlers canonicalizes');
  assert.equal(mig.player.name, 'Ash', 'identidad conservada');
  assert.equal(mig.reputations.SETTLERS, 25, 'reputación conservada');
  assert.equal(mig.properties[0].type, 'X-WING');
  const r2 = persist.saveRpg('explore2', mig, store);
  assert.ok(r2.ok && persist.loadRpg('explore2', store).ok, 'migrated saves');
}

// --- sin facción → valor seguro Independent, sin regalar progreso ajeno ---
{
  const noFac = {
    version: 1,
    seed: 7,
    biome: 'arid',
    player: { name: 'NoFac', level: 1, xp: 0, health: 100, maxHealth: 100, energy: 100, maxEnergy: 100, credits: 100 },
    inventory: { items: {} },
    reputations: {},
    properties: [],
    collected: [],
    flags: { profession: 'SCOUT', ship: 'X-WING' },
    missions: { active: [], done: [] }
  };
  const mig = persist.migrateRpgSave(noFac);
  assert.equal(mig.flags.faction, 'Independent', 'default seguro');
  assert.equal(mig.reputations.INDEPENDENT, 25);
  // Con historial propio no se añade reputación extra.
  const withHist = { ...noFac, flags: { faction: 'Empire' }, reputations: { EMPIRE: 5 } };
  const mig2 = persist.migrateRpgSave(withHist);
  assert.equal(mig2.reputations.EMPIRE, 5);
  assert.equal(mig2.flags.faction, 'Empire');
}

// --- sim v1 (3 facciones) migra a v2 sin redistribuir ---
{
  const fixture = () => ({
    planets: [
      { id: 'A1', name: 'A One', credit: 80, x: 0, y: 0, terrain: 'T', groundBase: 1, spaceBase: 1 },
      { id: 'A2', name: 'A Two', credit: 60, x: 10, y: 0, terrain: 'D', groundBase: 1, spaceBase: 1 }
    ],
    factions: ['Empire', 'Rebel', 'Underworld']
  });
  const g = model.createGalaxy(fixture(), 3);
  const ownersBefore = g.planets.map(p => p.owner).join(',');
  // Simular save v1 sin influence/bases.
  const v1 = { version: 1, seed: g.seed, day: 4, planets: g.planets, factions: g.factions.map(f => ({ id: f.id, credits: f.credits })), relations: g.relations, links: g.links, fleets: [], nextFleet: 1, wars: g.wars, cooldown: {}, log: [] };
  assert.ok(model.validateGalaxySave(v1).ok, 'v1 galaxy loads');
  assert.ok(model.validateGalaxySave({ ...v1, version: 2 }).ok, 'v2 galaxy loads');
  const back = sim.restoreGalaxy(v1);
  model.migrateSimToCatalog(back);
  model.ensureFaction(back, 'Hutt');
  assert.equal(back.planets.map(p => p.owner).join(','), ownersBefore, 'sin redistribuir');
  assert.ok(model.validateGalaxySave({ version: 2, planets: back.planets }).ok);
  const snap = sim.summarizeGalaxy(back);
  assert.ok(snap.influence && Array.isArray(snap.bases), 'v2 lleva influence/bases');
}

// --- mundo real: world.js y galaxy-map.js usan migración ---
{
  const world = read('js/rpg/planet-explore/world.js');
  assert.ok(world.includes('migrateRpgSave'), 'explore migra al cargar');
  const map = read('js/rpg/galaxy-map.js');
  assert.ok(map.includes('migrateRpgSave') && map.includes('migrateSimToCatalog'), 'mapa migra piloto y sim');
  assert.ok(map.includes('GALAXY_SAVE_VERSION') || map.includes('_galaxyVersion'), 'mapa versiona la sim');
  const html = read('../../public/rpg.html'.slice(12));
  void html;
}

console.log('ok test-rpg-save-migration.mjs');
