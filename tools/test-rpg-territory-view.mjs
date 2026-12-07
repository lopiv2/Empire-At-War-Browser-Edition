// RPG Fase 4 — visualización de territorios sin reconstruir la escena.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

for (const f of ['js/rpg/territory-view.js', 'js/rpg/galaxy-view.js', 'js/rpg/galaxy-info.js']) {
  const statics = [...read(f).matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} decoupled`);
}

const terr = await mod('js/rpg/territory-view.js');
const info = await mod('js/rpg/galaxy-info.js');

const galaxy = () => ({
  planets: [
    { index: 0, type: { name: 'TATOOINE' }, name: 'Tatooine', pos: [0, 0, 0], radius: 5, background: false, selectable: true, owner: 'Empire' },
    { index: 1, type: { name: 'HOTH' }, name: 'Hoth', pos: [10, 0, 0], radius: 5, background: false, selectable: true, owner: 'Rebel' }
  ],
  routes: [{ a: 0, b: 1 }]
});
const simWar = () => ({
  planets: [{ id: 'TATOOINE', owner: 'Empire', fleet: 4, fort: 2, credit: 10 }, { id: 'HOTH', owner: 'Rebel', fleet: 0, fort: 0, credit: 10 }],
  factions: [{ id: 'Empire' }, { id: 'Rebel' }, { id: 'Hutt' }],
  relations: { 'Empire|Rebel': 1, 'Rebel|Empire': 1 },
  influence: { Hutt: { points: 5 } },
  bases: [{ id: 'B1', owner: 'Hutt', planet: null, kind: 'network' }],
  fleets: [{ id: 'F1', owner: 'Empire', to: 'TATOOINE', strength: 3, eta: 1 }]
});

// --- badges: conflicto LOCAL (flotas), presencia, sin reconstruir ---
// La guerra estratégica NO pinta [WAR] en todo: solo inbound => conflicto local.
// El panel sigue mostrando la guerra estratégica (diplomacy/conflict.atWar).
{
  const badges = terr.computeBadges(galaxy(), simWar(), { flags: { faction: 'Hutt' } }, new Map([[0, 'Empire'], [1, 'Rebel']]));
  const t = badges.get(0);
  assert.ok(t.war, 'flota entrante => conflicto local');
  assert.equal(t.inbound, 1, 'flota entrante visible');
  assert.equal(t.fleet, 4);
  assert.ok(t.presences >= 1, 'Hutt vía rutas cuenta como presencia');
  assert.ok(t.presenceIds.includes('Hutt'), 'la presencia lleva el ID para colorear');
  assert.ok(t.presenceIds.length <= 3, 'máx 3 puntos por etiqueta');
  assert.ok(!badges.has(99), 'solo planetas reales');
  assert.deepEqual(Object.keys(terr.BADGE_SYMBOLS).sort(), ['base', 'fleet', 'inbound', 'presence', 'war']);
}

// --- guerra estratégica sin flotas: panel sí, mapa no ---
{
  const noFleet = { ...simWar(), fleets: [] };
  const badges = terr.computeBadges(galaxy(), noFleet, { flags: { faction: 'Hutt' } }, new Map([[0, 'Empire']]));
  assert.equal(badges.get(0)?.war || false, false, 'sin inbound no hay [WAR] aunque el dueño esté en guerra');
  const d = info.getPlanetDetails(galaxy(), noFleet, { flags: { faction: 'Hutt' } }, 0, new Map([[0, 'Empire']]));
  assert.equal(d.conflict.atWar, true, 'el panel sí informa la guerra estratégica');
}

// --- paz: sin insignia de guerra pero con influencia ---
{
  const peace = { ...simWar(), relations: { 'Empire|Rebel': 2, 'Rebel|Empire': 2 }, fleets: [] };
  const badges = terr.computeBadges(galaxy(), peace, { flags: { faction: 'Hutt' } }, new Map([[0, 'Empire']]));
  assert.equal(badges.get(0)?.war || false, false);
  assert.ok((badges.get(0)?.presences || 0) >= 1, 'influencia sigue visible en paz');
}

// --- planetBadge unitario y fondos excluidos ---
{
  const d = info.getPlanetDetails(galaxy(), simWar(), { flags: { faction: 'Hutt' } }, 0, new Map([[0, 'Empire']]));
  const b = terr.planetBadge(d);
  assert.equal(b.war, true);
  const bg = info.getPlanetDetails({ planets: [{ index: 0, name: 'X', pos: [0, 0, 0], background: true }] }, simWar(), null, 0);
  assert.equal(bg.background, true);
  assert.equal(bg.access.canVisit, false);
  assert.equal(terr.planetBadge(bg), null, 'fondos sin insignia');
}

// --- visor: setBadges solo repinta, colores por catálogo ---
{
  const game = read('js/game/galaxymap.js');
  assert.ok(game.includes('setBadges(map)'), 'visor expone setBadges');
  assert.ok(game.includes('colorProvider'), 'colores configurables');
  assert.ok(!game.includes('computeBadges'), 'el núcleo no calcula insignias (solo las pinta)');
  assert.ok(game.includes("ctx.fillStyle = css;"), 'la etiqueta conserva el color del dueño');
  const view = read('js/rpg/galaxy-view.js');
  assert.ok(view.includes('refreshTerritoryBadges'), 'capa expone refresco de insignias');
  const map = read('js/rpg/galaxy-map.js');
  assert.ok(map.includes('refreshTerritoryBadges'), 'mapa refresca tras tick/viaje');
  assert.ok(map.includes('factionIds()'), 'partidas nuevas usan las 15');
  assert.ok(map.includes('canOwnPlanets'), 'saves viejos suman redes sin redistribuir');
  assert.ok(map.includes('Planeta</div>') || map.includes('ficha contextual') || map.includes('focusBox'), 'panel contextual al seleccionar');
}

// --- sim nueva: 15 facciones, planetas solo para territoriales ---
{
  const model = await mod('js/rpg/galaxy-sim/model.js');
  const facs = await mod('js/rpg/factions.js');
  const data = {
    planets: Array.from({ length: 30 }, (_, i) => ({ id: 'P' + i, name: 'P ' + i, credit: 10, x: i * 10, y: 0, terrain: 'T', groundBase: 1, spaceBase: 1 })),
    factions: ['Empire', 'Rebel', 'Underworld']
  };
  const g = model.createGalaxy(data, 7, facs.factionIds());
  assert.equal(g.factions.length, 15, 'las 15 conviven');
  for (const p of g.planets) {
    assert.ok(facs.getFaction(p.owner).capabilities.canOwnPlanets, `${p.owner} puede poseer planetas`);
  }
  assert.ok(!new Set(g.planets.map(p => p.owner)).has('Hutt'), 'sindicatos sin planetas');
  assert.ok(!new Set(g.planets.map(p => p.owner)).has('Partisans'), 'insurgentes sin planetas');
}

// --- diplomacia ignora a las eliminadas ---
{
  const dead = simWar();
  dead.factions.push({ id: 'Hapes', alive: false });
  const d = info.getPlanetDetails(galaxy(), dead, { flags: { faction: 'Hutt' } }, 0, new Map([[0, 'Empire']]));
  assert.ok(!d.diplomacy.wars.includes('Hapes') && !d.diplomacy.allies.includes('Hapes') && !d.diplomacy.neutral.includes('Hapes'), 'muertas fuera de diplomacia');
  assert.ok(!d.factionsPresent.some(f => f.id === 'Hapes'), 'muertas sin presencia');
}

console.log('ok test-rpg-territory-view.mjs');
