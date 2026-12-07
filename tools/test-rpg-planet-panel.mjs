// RPG Fase 5 — panel de planeta con acciones solo implementadas.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

for (const f of ['js/rpg/planet-actions.js', 'js/rpg/galaxy-info.js']) {
  const statics = [...read(f).matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.')), `${f} decoupled`);
}

const acts = await mod('js/rpg/planet-actions.js');
const info = await mod('js/rpg/galaxy-info.js');

const galaxy = () => ({
  planets: [
    { index: 0, type: { name: 'TATOOINE' }, name: 'Tatooine', pos: [0, 0, 0], radius: 5, background: false, selectable: true, owner: 'Empire', station: { name: 'SSD' }, stationOwner: 'Empire', groundStructures: [1], orbitalStructures: [1, 2], garrison: [1] },
    { index: 1, type: { name: 'HOTH' }, name: 'Hoth', pos: [10, 0, 0], radius: 5, background: false, selectable: true, owner: 'Rebel', station: null, stationOwner: null, groundStructures: [], orbitalStructures: [], garrison: [] }
  ],
  routes: [{ a: 0, b: 1 }]
});
const sim = () => ({
  planets: [{ id: 'TATOOINE', owner: 'Empire', fleet: 2, fort: 1, credit: 10 }, { id: 'HOTH', owner: 'Rebel', fleet: 1, fort: 0, credit: 10 }],
  factions: [{ id: 'Empire' }, { id: 'Rebel' }],
  relations: { 'Empire|Rebel': 1, 'Rebel|Empire': 1 },
  influence: {},
  bases: [],
  fleets: []
});

// --- panel informa sin inventar; acciones gateadas ---
{
  const d = info.getPlanetDetails(galaxy(), sim(), { flags: { faction: 'Rebel' } }, 0, new Map([[0, 'Empire']]));
  assert.equal(d.name, 'Tatooine');
  assert.equal(d.owner, 'Empire');
  assert.equal(d.routes.count, 1);
  assert.deepEqual(d.routes.to, [1]);
  const open = acts.availablePlanetActions({ detail: d, dest: 0, travelCheck: { ok: false, reason: 'en guerra' }, hasActiveMissions: false });
  const travel = open.actions.find(a => a.id === 'travel');
  assert.equal(travel.enabled, false, 'en guerra no se viaja');
  const landable = acts.availablePlanetActions({ detail: d, dest: 0, travelCheck: { ok: true }, hasActiveMissions: true });
  assert.equal(landable.actions.find(a => a.id === 'land').enabled, false, 'contratos activos bloquean aterrizar');
  const ok = acts.availablePlanetActions({ detail: { ...d, selectable: true, background: false }, dest: 0, travelCheck: { ok: true }, hasActiveMissions: false });
  assert.ok(ok.actions.find(a => a.id === 'travel').enabled, 'ruta ok → viajar');
  assert.ok(ok.actions.find(a => a.id === 'land').enabled, 'visitar disponible');
  assert.ok(ok.actions.find(a => a.id === 'focus').enabled, 'centrar siempre');
  assert.ok(open.notes.join(' ').includes('superficie'), 'nota honesta: lo no orbital no es botón');
  assert.ok(!open.actions.some(a => ['trade', 'mission', 'base', 'contact'].includes(a.id)), 'nada sin implementar como botón');
  const bg = acts.availablePlanetActions({ detail: { background: true }, dest: -1, travelCheck: null });
  assert.equal(bg.actions.length, 0);
}

// --- mapa cablea raycaster → panel → handlers reales ---
{
  const map = read('js/rpg/galaxy-map.js');
  assert.ok(map.includes('view.onSelect'), 'raycaster abre el panel');
  assert.ok(map.includes('Planeta seleccionado'), 'panel muestra la ficha');
  assert.ok(map.includes('Hiperrutas ('), 'la ficha lista rutas disponibles');
  assert.ok(map.includes('availablePlanetActions'), 'acciones gateadas por facción/situación');
  assert.ok(map.includes('data-planet-a="travel"') && map.includes('data-planet-a="land"'), 'botones implementados');
  assert.ok(!/data-planet-a="(trade|mission|base|contact)"/.test(map), 'sin botones simulados');
}

// --- doble zoom abre la ficha estilo original con detalle real ---
{
  const map = read('js/rpg/galaxy-map.js');
  assert.ok(map.includes('view.onZoom'), 'el doble zoom abre la ficha');
  assert.ok(map.includes('zoomHud.style.display') && map.includes("zoomHud.style.display = 'block'"), 'el overlay se hace visible al pintar la ficha');
  assert.ok(map.includes('rpgZoomHud'), 'overlay sobre la vista 3D en zoom cercano');
  assert.ok(map.includes('Facción afín'), 'caja inferior derecha estilo original');
  assert.ok(!map.includes('VISTA PLANETA'), 'sin duplicado arriba a la izquierda');
  assert.ok(map.includes('data-z="info"'), 'PLANET INFO despliega el dossier bajo la caja');
  assert.ok(!map.includes('Vista planeta · ${fd.name}</div><div><b>'), 'la ficha ya no está arriba ni se duplica en el lateral');
  assert.ok(map.includes('view.setCurrent(current)'), 'el mapa marca el planeta actual en cada render');
  assert.ok(map.includes('Estación:') || map.includes('Sin estación'), 'la estación sale en su panel');
  assert.ok(!map.includes(' · estación ${stationName'), 'nada de estaciones en el lateral');
  const main = read('js/main.js');
  assert.ok(main.includes('soloStationSlot'), 'la órbita genera ranuras de estación');
  assert.ok(map.includes("FLEET 1") && map.includes('FLEET 2') && map.includes('FLEET 3'), 'tres paneles de flota estilo original');
  assert.ok(map.includes("import('../icons.js')"), 'atlas MT_CommandBar en diferido');
  assert.ok(read('js/game/galaxymap.js').includes('setCurrent(i)'), 'visor con marcador de posición actual');
  assert.ok(read('js/game/galaxymap.js').includes('moveTo(mx - 16'), 'triángulo doble tamaño arriba del planeta');
  assert.ok(read('js/game/galaxymap.js').includes('this.zoomIn(i)'), 'acercar con rueda entra en la vista del planeta');
  assert.ok(read('js/game/galaxymap.js').includes('this.pick(e.clientX - r.left'), 'usa el planeta bajo el cursor');
  assert.ok(map.includes('Error dibujando la vista del planeta'), 'un fallo del overlay se ve en pantalla, no en silencio');
  assert.ok(map.includes('Error dibujando el panel'), 'un fallo del lateral no mata la vista 3D');
  assert.ok(map.includes('data-z="land"') && map.includes('data-z="out"'), 'visitar/alejar en vista cercana');
  assert.ok(!map.includes('atLocation'), 'sin gating extra: todo como antes');
  assert.ok(map.includes("here ? `<button class=\"rpg-btn\" data-z=\"orbit\""), 'ORBITA solo se pinta donde estás');
  assert.ok(map.includes('aquí no hay botón ORBITA'), 'explica dónde estás si no sale');
  assert.ok(map.includes('Guarnición:') && map.includes('Facción afín') && map.includes('FLEET 1'), 'flotas, instalaciones e influencia en la ficha desplegable');
  const info = await mod('js/rpg/galaxy-info.js');
  const g = { planets: [{ index: 0, type: { name: 'TAT' }, name: 'Tat', pos: [0,0,0], radius: 1, background: false, selectable: true, owner: 'Empire', station: { name: 'ST' }, stationOwner: 'Empire', spaceLevel: 2, groundStructures: [{ type: { name: 'GB' } }], orbitalStructures: [], garrison: [{ type: { name: 'DIV' } }] }], routes: [] };
  const d = info.getPlanetDetails(g, { planets: [{ id: 'TAT', owner: 'Empire', fleet: 1, fort: 1, credit: 50 }], factions: [{id:'Empire'}], relations: {}, influence: {}, bases: [], fleets: [] }, null, 0, new Map([[0,'Empire']]));
  assert.equal(d.detail.stationName, 'ST');
  assert.deepEqual(d.detail.groundNames, ['GB']);
  assert.deepEqual(d.detail.garrisonNames, ['DIV']);
  assert.equal(d.detail.income, 50);
  const dt = info.getPlanetDetails({ planets: [{ index: 0, name: 'X', pos: [0,0,0], background: false, selectable: true }] }, { planets: [{ id: 'X', owner: 'Empire', fleet: 0, fort: 1, credit: 0, terrain: 'Desert' }], factions: [{id:'Empire'}], relations: {}, influence: {}, bases: [], fleets: [] }, null, 0, new Map());
  assert.equal(dt.detail.terrain, 'Desert', 'terreno de la sim como respaldo');
}

console.log('ok test-rpg-planet-panel.mjs');
