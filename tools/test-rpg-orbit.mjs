// Órbita libre (?orbit): vuelo en solitario con tu caza, sin enemigos.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const vb = await mod('js/rpg/missions/voyage-battle.js');

// --- URL de órbita: sin eship, con estación del planeta y retorno ---
{
  assert.ok(/^M-\d+-\d+-[A-Z0-9_]+$/.test(vb.orbitId(7, 3, 12)), 'orbitId pasa el filtro rpgLink');
  const url = vb.buildOrbitUrl({ missionId: vb.orbitId(1, 2, 3), ship: 'X-WING', wing: 'X-WING_SQUADRON', faction: 'Rebel', enemy: 'Hutt', station: 'E_Ground_Barracks', sowner: 'Empire', map: 'KUAT', returnUrl: 'rpg.html?galaxy=3d' });
  const q = new URLSearchParams(url.split('?')[1]);
  assert.ok(url.startsWith('play.html?'), 'va a batalla');
  assert.ok(q.has('orbit'), 'modo órbita');
  assert.equal(q.get('ship'), 'X-WING', 'tu caza');
  assert.equal(q.get('wing'), 'X-WING_SQUADRON', 'y el ala de respaldo');
  assert.ok(!q.has('eship'), 'sin enemigos: ni rastro de eship');
  assert.equal(q.get('faction'), 'Rebel');
  assert.equal(q.get('enemy'), 'Hutt', 'dueño del planeta');
  assert.equal(q.get('station'), 'E_Ground_Barracks', 'estación exacta de la campaña');
  assert.equal(q.get('sowner'), 'Empire', 'dueño de la estación');
  assert.ok((q.get('rpgMission') || '').includes('ORBIT'), 'misión trazable');
  assert.equal(q.get('rpgReturn'), 'rpg.html?galaxy=3d', 'retorno al mapa');
  assert.equal(vb.battleFaction('Settlers'), 'Rebel', 'colonos con excedente rebelde');
  assert.equal(vb.teamFactionOf('Hapes'), 'Neutral', 'regionales a Neutral');
  assert.equal(vb.teamFactionOf('Empire'), 'Empire', 'grandes tal cual');
}

// --- main.js: rama ?orbit en solitario, duelo intacto ---
{
  const main = read('js/main.js');
  assert.ok(main.includes("params.has('orbit')"), 'rama ?orbit');
  assert.ok(main.includes('solo: true'), 'marca solo');
  assert.ok(main.includes('pickName(wantShip)'), 'usa el primero que exista de verdad');
  assert.ok(main.includes("Got ship="), 'si nada existe lo dice en pantalla');
  assert.ok(main.includes('armies: [[ship], []]'), 'bando rival vacío, sin naves inventadas');
  assert.ok(main.includes('spaceShooter: true'), 'arranca en cabina como el duelo');
  assert.ok(main.includes('!this.setup.instant.solo'), 'la caza del duelo no busca enemigo en solo');
  assert.ok(main.includes("params.get('eship')"), 'el duelo 1v1 sigue exigiendo eship');
  assert.ok(main.includes('canonTeam'), 'equipos canonizados (Neutral incluido)');
  assert.ok(main.includes('instant.station'), 'la estación viaja en el setup');
}

// --- la sim deja volar solo: sin victoria automática ---
{
  const sf = read('js/game/spacefleet.js');
  assert.ok(sf.includes('instant?.solo'), 'outOfTickets respeta solo');
  const rules = read('js/game/instantrules.js');
  assert.ok(rules.includes('solo = false'), 'InstantRules acepta modo solo sin romper el resto');
  assert.ok(rules.includes('if (this.solo) return'), 'en órbita no hay arbitraje: ni victoria ni derrota automáticas');
  const ib = read('js/game/instantbattle.js');
  assert.ok(ib.includes('instant?.solo'), 'la batalla principal propaga solo');
  assert.ok(ib.includes('!setup?.instant?.solo'), 'en órbita ya estás allí: sin viaje de llegada');
}

// --- hangares: en órbita se abren, y se aterriza donde dejen las relaciones ---
{
  const sf = read('js/game/spacefleet.js');
  assert.ok(sf.includes('this.openHangar(S)'), 'hangares abiertos también en solo');
  assert.ok(sf.includes('H.clear(i)'), 'pistas libres de entrada: sin oleadas que las vacíen');
  const sh = read('js/game/spaceshooter.js');
  assert.ok(sh.includes('dockHangar()'), 'hangar de aterrizaje centralizado');
  assert.ok(sh.includes('isHostile(g.human.factionName, solo.sowner)'), 'en guerra no hay permiso de hangar');
  assert.ok(sh.includes("hangarOf(g.human.team)"), 'el propio primero: duelos y Conquest intactos');
  assert.ok(sh.includes('const H = this.dockHangar();'), 'E y pad usan la misma puerta');
  assert.ok(sf.includes('H.tick(real'), 'el tick restaura la escala al volver a bordo (sin oleadas)');
}

// --- pausa con retorno al mapa (mismo patrón que el informe de batalla) ---
{
  const menus = read('js/game/menus.js');
  assert.ok(menus.includes('IDC_SWR_ORBIT_RETURN'), 'botón de retorno en pausa');
  assert.ok(menus.includes('instant?.solo'), 'solo en órbita libre');
  assert.ok(menus.includes('leaveTo(g.rpgLink.returnUrl)'), 'vuelve al mapa tal cual');
}

// --- mapa: ORBITA con la estación exacta del planeta ---
{
  const map = read('js/rpg/galaxy-map.js');
  const main = read('js/main.js');
  const vis = map.indexOf('VISITAR');
  const orb = map.indexOf('>ORBITA<');
  const ale = map.indexOf('>ALEJAR<');
  assert.ok(vis >= 0 && orb > vis && ale > orb, 'ORBITA entre VISITAR y ALEJAR');
  assert.ok(map.includes('data-z="orbit"'), 'botón cableado');
  assert.ok(map.includes('buildOrbitUrl'), 'usa el constructor de URL');
  assert.ok(map.includes('orbitId('), 'misión trazable');
  assert.ok(map.includes('duelCraftOf(ship, false)'), 'aparato sin cañones antes de rendirse');
  assert.ok(map.includes('ala desplegable tal cual'), 'el ala sirve si es desplegable');
  assert.ok(map.includes('[orbit ship]'), 'diagnóstico en consola del caza resuelto');
  assert.ok(map.includes('listStarterWings'), 'fallback a alas reales si no hay caza');
  assert.ok(map.includes('teamFactionOf'), 'equipos canonizados sin inventar facciones');
  assert.ok(map.includes('P.station?.name'), 'estación exacta de la campaña');
  assert.ok(main.includes('soloStation'), 'la estación del planeta va a su ranura');
  assert.ok(main.includes('t.station = t.firstStation = u'), 'la estación queda registrada aunque el mapa no traiga ranuras');
  assert.ok(map.includes('if (traveling || pending || battleReturn)'), 'en reposo: no suspende viajes');
}

console.log('ok test-rpg-orbit.mjs');
