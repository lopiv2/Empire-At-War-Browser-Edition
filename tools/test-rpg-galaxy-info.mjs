// RPG Fases 2-3 — 15 facciones conectadas al dato galáctico original.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const staticsOf = src => [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
for (const f of ['js/rpg/galaxy-info.js', 'js/rpg/galaxy-view.js']) {
  assert.ok(staticsOf(read(f)).every(s => !s.includes('game/') && s.startsWith('.')), `${f} decoupled`);
}

const info = await mod('js/rpg/galaxy-info.js');
const factions = await mod('js/rpg/factions.js');
const integ = await mod('js/rpg/faction-integration.js');
const creation = await mod('js/rpg/rpg-core/creation.js');

// --- mismo sistema de IDs que la creación (15) ---
assert.equal(factions.factionIds().length, 15);
assert.deepEqual([...creation.CREATION_FACTIONS].sort(), [...factions.factionIds()].sort());
for (const id of factions.factionIds()) {
  assert.ok(factions.getFaction(id), `${id} in catalog`);
  assert.ok(factions.resolveFactionId(id.toLowerCase()) === id, `${id} case-insensitive`);
}

const galaxy = () => ({
  planets: [
    { index: 0, type: { name: 'TATOOINE' }, name: 'Tatooine', pos: [10, 20, 5], radius: 5, background: false, selectable: true, owner: 'Empire', station: { name: 'SSD' }, stationOwner: 'Empire', groundStructures: [1], orbitalStructures: [1], garrison: [1, 2] },
    { index: 1, type: { name: 'HOTH' }, name: 'Hoth', pos: [30, 40, 0], radius: 5, background: false, selectable: true, owner: 'Rebel', station: null, stationOwner: null, groundStructures: [], orbitalStructures: [], garrison: [] },
    { index: 2, type: { name: 'BACKDROP' }, name: 'Backdrop', pos: [0, 0, 0], radius: 5, background: true, selectable: false, owner: null, station: null, groundStructures: [], orbitalStructures: [], garrison: [] }
  ],
  routes: [{ a: 0, b: 1, type: { name: 'HYPER' } }]
});
const sim = () => ({
  planets: [
    { id: 'TATOOINE', owner: 'Empire', fleet: 4, fort: 2, credit: 80 },
    { id: 'HOTH', owner: 'Rebel', fleet: 1, fort: 1, credit: 60 }
  ],
  factions: [{ id: 'Empire' }, { id: 'Rebel' }, { id: 'Hutt' }, { id: 'Partisans' }, { id: 'Hapes' }],
  relations: { 'Empire|Rebel': 1, 'Rebel|Empire': 1, 'Rebel|Partisans': 0, 'Partisans|Rebel': 0, 'Hutt|Empire': 2, 'Empire|Hutt': 2 },
  influence: { Hutt: { points: 5 }, Partisans: { points: 3 }, Hapes: { points: 0 } },
  bases: [{ id: 'B1', owner: 'Hutt', planet: null, kind: 'network' }],
  fleets: [{ id: 'F1', owner: 'Empire', from: 'HOTH', at: 'HOTH', to: 'TATOOINE', strength: 6, eta: 2 }]
});

// --- 1. potencias territoriales: ownership + militar + conflicto ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Rebel' } }, 0, new Map([[0, 'Empire'], [1, 'Rebel']]));
  assert.equal(d.id, 'TATOOINE');
  assert.deepEqual(d.pos, [10, 20, 5]);
  assert.equal(d.owner, 'Empire');
  assert.equal(d.ownerCategory, 'great');
  assert.equal(d.ownerTerritoryMode, 'planet');
  assert.equal(d.military.fleet, 4);
  assert.equal(d.military.fort, 2);
  assert.equal(d.playerRelation, 1);
  assert.equal(d.playerRelationLabel, 'war');
  assert.deepEqual(d.diplomacy.wars, ['Rebel']);
  assert.equal(d.conflict.atWar, true);
  assert.equal(d.conflict.inboundFleets, 1);
  assert.equal(d.structures.garrison, 2);
  assert.equal(d.access.canVisit, false, 'en guerra no hay acceso');
  assert.ok(d.factionsPresent.some(f => f.id === 'Empire' && f.mode === 'owner'));
}

// --- 2. sindicatos: rutas e influencia sin planetas ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Hutt' } }, 0, new Map([[0, 'Empire']]));
  const hutt = d.factionsPresent.find(f => f.id === 'Hutt');
  assert.ok(hutt && hutt.mode === 'route', 'Hutt presente vía rutas, sin ownership');
  assert.ok(hutt.detail.includes('no ownership'));
  assert.equal(d.influence.byFaction.Hutt, 5);
  assert.equal(d.installations.tradeRoutes, 1);
  assert.notEqual(d.owner, 'Hutt', 'sindicatos no se apropian del planeta');
}

// --- 3. insurgentes: células e influencia ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Partisans' } }, 1, new Map([[1, 'Rebel']]));
  assert.equal(d.playerRelation, 0);
  assert.equal(d.playerRelationLabel, 'allied');
  const cells = d.factionsPresent.find(f => f.id === 'Partisans');
  assert.ok(cells && cells.mode === 'influence', 'Partisans como células');
  assert.equal(d.access.canVisit, true);
}

// --- 4. regionales limitados: sin presencia inventada ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Hapes' } }, 0, new Map([[0, 'Empire']]));
  assert.ok(!d.factionsPresent.some(f => f.id === 'Hapes'), 'Hapes sin influencia no inventa presencia');
  assert.equal(factions.getFaction('Hapes').capabilities.territoryMode, 'planet');
  assert.equal(factions.getFaction('Hutt').capabilities.territoryMode, 'network');
  assert.equal(factions.getFaction('Partisans').capabilities.territoryMode, 'influence');
}

// --- fondo no seleccionable ni visitable ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Hutt' } }, 2);
  assert.equal(d.background, true);
  assert.equal(d.access.canVisit, false);
  assert.equal(info.listSelectablePlanets(galaxy(), sim()).length, 2);
}

console.log('ok test-rpg-galaxy-info.mjs');
