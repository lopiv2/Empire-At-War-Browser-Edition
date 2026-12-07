// RPG Fase 2 — reutilización del mapa original sin duplicar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const staticsOf = src => [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);

// --- la capa RPG no importa el núcleo en estático (dinámico sí) ---
for (const f of ['js/rpg/galaxy-view.js', 'js/rpg/galaxy-info.js', 'js/rpg/galaxy-source.js']) {
  const statics = staticsOf(read(f));
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} stays decoupled: ` + statics.join(','));
}
assert.ok(!staticsOf(read('js/rpg/galaxy-map.js')).some(s => s.includes('game/')), 'galaxy-map.js ya no acopla game/ en estático');
assert.ok(read('js/rpg/galaxy-view.js').includes("import('../game/galaxymap.js')"), 'el visor se carga en dinámico');

// --- colores: originales del db para las 3, catálogo para las 12 nuevas ---
{
  const view = await mod('js/rpg/galaxy-view.js');
  assert.ok(typeof view.initRpgMap === 'function' && typeof view.refreshRpgMap === 'function');
  const c = view.rpgColorProvider('Hutt');
  assert.ok(Array.isArray(c) && c.length === 3 && c.every(Number.isFinite), 'Hutt tiene color sin db');
  assert.equal(view.rpgColorProvider('Empire'), null, 'Empire usa el db original');
  assert.equal(view.rpgColorProvider('Rebel'), null, 'Rebel usa el db original (rojo)');
  assert.equal(view.rpgColorProvider('Underworld'), null, 'Underworld usa el db original');
  assert.equal(view.rpgColorProvider('NOPE'), null, 'desconocida → fallback db');
  const gameView = read('js/game/galaxymap.js');
  assert.ok(gameView.includes('colorProvider'), 'GalaxyMapView admite colorProvider aditivo');
  assert.ok(gameView.includes("db?.faction?.(owner)"), 'Conquest sigue usando db por defecto');
}

// --- consulta de planetas sobre datos originales + sim ---
{
  const info = await mod('js/rpg/galaxy-info.js');
  const galaxy = {
    planets: [
      { index: 0, type: { name: 'TATOOINE' }, name: 'Tatooine', pos: [10, 20, 0], radius: 5, background: false, selectable: true, owner: 'Empire', station: null, groundStructures: [1], orbitalStructures: [], garrison: [1, 2] },
      { index: 1, type: { name: 'HOTH' }, name: 'Hoth', pos: [30, 40, 0], radius: 5, background: false, selectable: true, owner: 'Rebel', station: null, groundStructures: [], orbitalStructures: [], garrison: [] }
    ],
    routes: [{ a: 0, b: 1 }]
  };
  const sim = {
    planets: [{ id: 'TATOOINE', owner: 'Empire', fleet: 4, fort: 2, credit: 80 }, { id: 'HOTH', owner: 'Rebel', fleet: 1, fort: 1, credit: 60 }],
    relations: { 'Hutt|Empire': 2, 'Empire|Hutt': 2 },
    influence: { Hutt: { points: 5 } },
    bases: [{ id: 'B1', owner: 'Hutt', planet: null, kind: 'network' }],
    factions: [{ id: 'Empire' }, { id: 'Rebel' }, { id: 'Hutt' }]
  };
  const d = info.getPlanetDetails(galaxy, sim, { flags: { faction: 'Hutt' } }, 0, new Map([[0, 'Empire'], [1, 'Rebel']]));
  assert.equal(d.id, 'TATOOINE');
  assert.deepEqual(d.pos, [10, 20, 0]);
  assert.equal(d.owner, 'Empire');
  assert.equal(d.military.fleet, 4);
  assert.equal(d.routes.count, 1);
  assert.deepEqual(d.routes.to, [1]);
  assert.equal(d.playerRelation, 2);
  assert.equal(d.access.canVisit, true);
  const war = info.getPlanetDetails(galaxy, { ...sim, relations: { 'Hutt|Empire': 1, 'Empire|Hutt': 1 } }, { flags: { faction: 'Hutt' } }, 0);
  assert.equal(war.access.canVisit, false, 'en guerra no se visita');
  assert.equal(info.listSelectablePlanets(galaxy, sim).length, 2);
  assert.equal(info.ownerAt(galaxy, null, null, 1), 'Rebel', 'sin sim: dueño de campaña');
}

console.log('ok test-rpg-galaxy-view.mjs');
