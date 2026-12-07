// galaxy-map.js — Galaxy Mode con el mapa galáctico ORIGINAL + viaje HITO 9.
//
// Capa RPG sobre GalaxyMapView (game/galaxymap.js) vía rpg/galaxy-view.js:
// la sim RPG aporta dueños/influencia, el visor solo representa.
// Seleccionar informa y fija destino; nunca conquista.
// Viaje HITO 9 (rpg-core/voyage.js, puro y determinista): combustible en el
// inventario del piloto, duración por coste oficial del tramo, bloqueos de
// mundos enemigos fortificados, peligro por facción, e intercepciones /
// encuentros con resolución abstracta (sin motor de combate). Al llegar se
// puede aterrizar: buildTravelState() + rpg.html?planet= (cierra el bucle con
// la slice 4). Sin rutas inventadas, sin segundas galaxias.
import { findPath, hasDirectRoute } from './galaxy-source.js';
import { initRpgMap, refreshRpgMap, refreshTerritoryBadges } from './galaxy-view.js';
import { getPlanetDetails } from './galaxy-info.js';
import { availablePlanetActions } from './planet-actions.js';
import {
  FUEL_ITEM, FUEL_PER_LEG, START_FUEL, FUEL_PRICE, VOYAGE_SPEED,
  fuelOf, addFuel, spendFuel, refuelCost, legDays, voyageFuel, voyageDays,
  planVoyage, voyageRng, rollLegEvent, applyLegEvent, eventText
} from './rpg-core/voyage.js';
import { travelWorld, buildTravelState } from './rpg-core/travel.js';
import { createPlayer } from './rpg-core/player.js';
import { resolveFactionId, getFaction, factionIds, FACTIONS, engineShipFactionOf } from './factions.js';
import { getPlayerFactionId } from './faction-integration.js';
import {
  voyageId, buildDuelUrl, buildOrbitUrl, orbitId, teamFactionOf, saveIntent, loadIntent, clearIntent, VOYAGE_MAP,
  applyVoyageOutcome, readOutcome as readVoyageOutcome, consumeOutcome as consumeVoyageOutcome
} from './missions/voyage-battle.js';

function el(tag, cls, html) {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (html !== undefined) d.innerHTML = html;
  return d;
}

function planetInfo(galaxy, sim, index) {
  // FASE RPG-2: detalle consultable (owner/influencia/rutas) sin inventar.
  // Se conserva la forma {index,id,name,pos,sim,routes} que usa el panel.
  const d = getPlanetDetails(galaxy, sim, null, index, null);
  if (!d) return null;
  const key = String(galaxy.planets[index]?.type?.name || galaxy.planets[index]?.name || '').toUpperCase();
  const s = sim?.planets?.find(q => String(q.id).toUpperCase() === key);
  return {
    index,
    id: d.id,
    name: d.name,
    pos: d.pos,
    sim: s || null,
    routes: d.routes.count,
    owner: d.owner,
    details: d
  };
}

export async function mountGalaxyMap(root, query) {
  root.innerHTML = '';
  // Cualquier error no controlado se muestra en pantalla (además de consola):
  // una vista vacía y muda no ayuda a nadie a diagnosticar.
  if (!window.__swrRpgErrBox) {
    window.__swrRpgErrBox = true;
    window.addEventListener('error', ev => {
      try {
        let box = document.getElementById('rpgErrBox');
        if (!box) {
          box = document.createElement('div');
          box.id = 'rpgErrBox';
          box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;background:rgba(60,0,0,.9);border:1px solid #ff6a55;color:#fff;padding:6px 10px;font:12px monospace;max-width:60vw;white-space:pre-wrap';
          document.body.appendChild(box);
        }
        box.textContent = 'Error: ' + String(ev?.message || ev?.error || ev).slice(0, 300);
      } catch { /* nada */ }
    });
  }
  const wrap = el('div', '');
  wrap.style.cssText = 'position:fixed;inset:0;display:flex;background:#010307;color:#d7f3ff;font:13px/1.6 monospace';
  const stage = el('div', '');
  stage.style.cssText = 'position:relative;flex:1;min-width:0;background:#000';
  const side = el('div', '');
  side.style.cssText = 'width:340px;max-width:92vw;overflow-y:auto;padding:12px 14px;border-left:1px solid #4fd2ff33;background:#020608';
  wrap.append(stage, side);
  root.appendChild(wrap);

  const say = html => {
    side.innerHTML = html;
  };

  say('<div class="rpg-h2">Cargando galaxia original…</div><div class="rpg-dim">Modelos, coordenadas y rutas de tu copia del juego.</div>');
  let mods;
  try {
    const [{ loadGalaxyData }, modelMod, simMod, persist] = await Promise.all([
      import('./galaxy-sim/data.js'),
      import('./galaxy-sim/model.js'),
      import('./galaxy-sim/sim.js'),
      import('./rpg-core/persist.js')
    ]);
    mods = { loadGalaxyData, modelMod, simMod, persist };
  } catch (e) {
    say(`<div class="rpg-h2">Galaxy no disponible</div><div>${e.message}</div>`);
    return;
  }
  const { loadGalaxyData, modelMod, simMod, persist } = mods;
  const { createGalaxy } = modelMod;
  const { ensureFaction, migrateSimToCatalog } = modelMod;
  const { tickGalaxy, summarizeGalaxy, restoreGalaxy } = simMod;
  const { saveSlot, loadSlot, saveRpg, loadRpg } = persist;

  // 1-2. Galaxia ORIGINAL + sim RPG (dueños dinámicos) sobre el mapa real.
  // FASE RPG-2: initRpgMap() carga startingGalaxy() y crea el visor;
  // refreshRpgMap() aplica la sim sin reconstruir la escena.
  const seed = parseInt(query.get('galaxy-seed') || query.get('seed') || '1', 10);
  const slot = query.get('slot') || 'auto';
  const freeFuel = query.get('fuel') === 'inf'; // hook de pruebas: ⛽ ilimitado
  let sim = null;
  let galaxy = null;
  let mapApi = null;
  try {
    const skel = await loadGalaxyData();
    // Partidas nuevas: las 15 del catálogo (territoriales con planetas,
    // redes/bases/influencia sin planetas). Partidas guardadas: se restauran
    // abajo y migran sin redistribuir.
    let freshIds = null;
    try { freshIds = factionIds(); } catch { freshIds = null; }
    sim = createGalaxy(skel, Number.isFinite(seed) ? seed : 1, freshIds || undefined);
    // FASE 5: acepta v1 (HITO 6) y v2 (FASE 4: influence/bases).
    const { validateGalaxySave, GALAXY_SAVE_VERSION } = modelMod;
    const saved = loadSlot('swr-galaxy-save', slot, validateGalaxySave);
    if (saved.ok && saved.state.seed === sim.seed) {
      try {
        sim = restoreGalaxy(saved.state);
      } catch {
        /* partida guardada incompatible: se usa la nueva */
      }
    }
    // FASE 4/5: migrar saves viejos (3 facciones) sin redistribuir planetas.
    // Además se registran las redes/bases/influencias (no necesitan planetas)
    // para que las 15 sean consultables también en saves antiguos.
    try {
      migrateSimToCatalog(sim);
      for (const f of FACTIONS.filter(x => !x.capabilities.canOwnPlanets)) {
        try { ensureFaction(sim, f.id); } catch { /* una falla no bloquea */ }
      }
    } catch { /* sim mínima: se usa tal cual */ }
    // Exponer validador/versión para persistSim().
    sim._galaxyValidate = validateGalaxySave;
    sim._galaxyVersion = GALAXY_SAVE_VERSION;
  } catch (e) {
    console.warn('sim RPG no disponible, solo mapa:', e.message);
  }

  // 3. Piloto (explore-save): combustible, créditos, casco y contratos viven
  // aquí. Sin save previo se crea un invitado y se persiste en el slot.
  const pilotSlot = query.get('pilot') || 'explore';
  let pilot = null;
  let pilotNote = '';
  try {
    const r = loadRpg(pilotSlot);
    if (r.ok) {
      pilot = r.state;
      pilotNote = `piloto ${pilot.player?.name || '?'} (slot ${pilotSlot})`;
    }
  } catch (e) {
    console.warn('piloto ilegible:', e.message);
  }
  if (!pilot) {
    const guestRaw = query.get('faction') || sim?.factions?.[0]?.id || 'Empire';
    const guestFaction = resolveFactionId(guestRaw) || 'Empire';
    pilot = {
      seed: 7, biome: 'arid',
      player: createPlayer({ name: 'Pilot' }),
      inventory: { items: {} },
      reputations: {},
      properties: [],
      collected: [],
      flags: { faction: guestFaction },
      missions: { active: [], done: [] }
    };
    pilotNote = `piloto invitado (slot ${pilotSlot}, se guarda al viajar)`;
  }
  // FASE 5: migrar piloto v1 (sin factionCatalogVersion / con Settlers / sin
  // facción) en memoria, sin sobrescribir el slot hasta el próximo guardado.
  try {
    const { migrateRpgSave } = await import('./rpg-core/persist.js');
    if (pilot) pilot = migrateRpgSave(pilot) || pilot;
  } catch { /* sin migración: se usa tal cual */ }
  // FASE 4: canonizar facción legacy y registrar al jugador en la sim.
  if (pilot?.flags?.faction) {
    const canon = resolveFactionId(pilot.flags.faction) || pilot.flags.faction;
    pilot.flags.faction = canon;
  }
  if (sim && pilot?.flags?.faction) {
    try {
      const before = sim.factions.length;
      ensureFaction(sim, pilot.flags.faction);
      if (sim.factions.length !== before) {
        try {
          const validate = sim._galaxyValidate || (s => (s && (s.version === 1 || s.version === 2) && Array.isArray(s.planets) ? { ok: true } : { ok: false, reason: 'bad shape' }));
          saveSlot('swr-galaxy-save', sim._galaxyVersion || 2, slot, summarizeGalaxy(sim), validate);
        } catch { /* se persiste en el próximo viaje */ }
      }
    } catch (e) {
      console.warn('facción del jugador no registrada:', e.message);
    }
  }
  // Migración honesta: saves anteriores a HITO 9 no tienen la clave de
  // combustible; se dota una vez. Un 0 explícito se respeta (a repostar).
  if (pilot.inventory?.items && !(FUEL_ITEM in pilot.inventory.items)) {
    addFuel(pilot, START_FUEL);
    try {
      saveRpg(pilotSlot, pilot);
    } catch {
      /* se persiste en el próximo viaje */
    }
  }

  // 4. Visor original vía capa reutilizable (sin duplicar planetas/rutas).
  let owners = new Map();
  let missing = [];
  let fallbacks = [];
  let viewPlanets = [];
  let view = null;
  let db = null;
  try {
    mapApi = await initRpgMap(stage, { campaign: query.get('campaign') || '' });
    galaxy = mapApi.galaxy;
    db = mapApi.db;
    view = mapApi.view;
    const refreshed = refreshRpgMap(mapApi, sim);
    owners = refreshed.owners;
    missing = refreshed.missing;
    fallbacks = refreshed.fallbacks;
    viewPlanets = galaxy.planets.map(p => ({ ...p, pos: [...p.pos] }));
    // El visor guarda su propia copia; esta vista local es para lógica RPG.
    view.planets = galaxy.planets.map(p => ({ ...p, pos: [...p.pos] }));
    // FASE 4: insignias iniciales (guerra/influencia/flotas/bases) sin reconstruir.
    try { await refreshTerritoryBadges(mapApi, sim, pilot); } catch (e) { console.warn('badges:', e.message); }
  } catch (e) {
    say(`<div class="rpg-h2">${sim ? 'El visor no arrancó' : 'Sin datos del juego'}</div><div>${e.message}</div>${sim ? '' : '<div class="rpg-dim">Sirve con el juego montado (SWR_GAME). No se genera ninguna galaxia alternativa.</div>'}`);
    return;
  }

  // Estado RPG de viaje (separado del visor: el visor nunca muta la sim).
  // FASE 4: la facción del jugador es el ID canónico del catálogo.
  const faction = getPlayerFactionId(pilot) || resolveFactionId(query.get('faction')) || sim?.factions?.[0]?.id || owners.get(0);
  const firstOf = f => viewPlanets.findIndex(p => !p.background && p.selectable !== false && (owners.get(p.index) === f));
  let current = (() => {
    const named = query.get('current');
    if (named) {
      const i = viewPlanets.findIndex(p => String(p.type?.name || p.name).toUpperCase() === String(named).toUpperCase());
      if (i >= 0) return i;
    }
    const mine = firstOf(faction);
    return mine >= 0 ? mine : viewPlanets.findIndex(p => !p.background);
  })();
  let dest = -1;
  let traveling = false;
  let pending = null; // intercepción abordable en pausa: {legs, i, from0, to0, leg, event, enemy}
  let battleReturn = null; // vuelta de batalla sin resultado: {missionId, intent}
  let zoomed = false; // vista cercana de planeta (doble clic / Enter), estilo original
  let zoomPlanet = -1;
  let zoomFull = false; // dossier completo desplegado bajo la caja compacta
  const voyageLog = [];

  const persistSim = () => {
    if (!sim || !mapApi) return;
    try {
      const validate = sim._galaxyValidate || (s => (s && (s.version === 1 || s.version === 2) && Array.isArray(s.planets) ? { ok: true } : { ok: false, reason: 'bad shape' }));
      saveSlot('swr-galaxy-save', sim._galaxyVersion || 2, slot, summarizeGalaxy(sim), validate);
      const next = refreshRpgMap(mapApi, sim);
      for (const [k, v] of next.owners) owners.set(k, v);
      // FASE 4: tras cada tick/viaje, solo repinta insignias.
      refreshTerritoryBadges(mapApi, sim, pilot).catch(() => {});
    } catch (e) {
      console.warn('sim no persistida:', e.message);
    }
  };
  const persistPilot = () => {
    try {
      saveRpg(pilotSlot, pilot);
    } catch (e) {
      console.warn('piloto no persistido:', e.message);
    }
  };

  const hyperspace = el('div', '');
  hyperspace.style.cssText = 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(79,210,255,.25),rgba(0,0,0,.85) 70%);color:#fff;letter-spacing:6px;font-size:22px;z-index:5;pointer-events:none';
  hyperspace.textContent = 'HYPERSPACE';
  stage.appendChild(hyperspace);

  // FASE 5b: overlay estilo original sobre la vista 3D en zoom cercano.
  // Replica la disposición del Conquest (bloque superior, ficha lateral,
  // barra inferior) solo con datos reales: sim + fuerzas iniciales del
  // juego. Sin flotas/base-layout/minimapa falsos: esos sistemas viven en
  // Galactic Conquest con unidades reales, no en números abstractos.
  const zoomHud = el('div', '');
  zoomHud.id = 'rpgZoomHud';
  zoomHud.style.cssText = 'position:absolute;inset:0;display:none;z-index:4;pointer-events:none;font:12px/1.5 monospace;color:#fdf8d4';
  stage.appendChild(zoomHud);
  const ZBOX = 'background:rgba(2,6,10,.78);border:1px solid rgba(195,171,2,.45);padding:8px 12px;max-width:320px';
  // Iconos originales del atlas (MT_CommandBar), igual que el HUD de Conquest.
  // Se cargan una vez en diferido; al llegar se repinta el overlay.
  let iconsApi = null;
  let iconsLoading = null;
  function ensureIcons() {
    if (iconsApi || iconsLoading) return;
    iconsLoading = import('../icons.js')
      .then(async m => {
        try {
          await m.loadIcons();
        } catch { /* atlas opcional */ }
        iconsApi = m;
        iconsLoading = null;
        try {
          render();
        } catch { /* nada */ }
      })
      .catch(() => {
        iconsLoading = null;
      });
  }
  const iconNameOf = t => {
    try {
      if (!t) return null;
      const direct = t.str?.('Icon_Name');
      if (direct) return { icon: direct, name: t.name };
      const sub = t.list?.('Company_Units')?.[0] || t.list?.('Squadron_Units')?.[0];
      if (sub && db) {
        const st = db.type(sub);
        const si = st?.str?.('Icon_Name');
        if (si) return { icon: si, name: t.name };
      }
      return { icon: null, name: t.name };
    } catch {
      return null;
    }
  };
  function renderZoomHud() {
    if (!zoomed || zoomPlanet < 0) {
      zoomHud.style.display = 'none';
      zoomHud.innerHTML = '';
      return;
    }
    const fd = getPlanetDetails(galaxy, sim, pilot, zoomPlanet, owners);
    if (!fd) {
      zoomHud.style.display = 'none';
      zoomHud.innerHTML = '';
      return;
    }
    // La ficha completa vive aquí (ya no se duplica en el lateral).
    const dd = fd.detail || {};
    const list = a => (a && a.length ? a.join(' · ') : '—');
    const pres = (fd.factionsPresent || []).filter(f => f.id !== fd.owner).map(f => `${f.name} (${f.mode})`).join(' · ') || '—';
    const topInf = Object.entries(fd.influence.byFaction || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}: ${v}`).join(' · ') || '—';
    const neigh = (fd.routes.to || []).map(i => {
      const p = galaxy.planets[i];
      return p ? `${p.name} (${owners.get(i) ?? p.owner ?? '—'})` : null;
    }).filter(Boolean);
    // Tira BASE LAYOUT con iconos originales (tipos reales del planeta).
    // Pequeña (26px) y sobre el planeta: abajo-izquierda del visor 3D.
    // Sin icono no se inventa nada: caja con iniciales.
    ensureIcons();
    const P = galaxy.planets[zoomPlanet];
    const cells = [...(P?.groundStructures || []), ...(P?.garrison || [])]
      .map(u => iconNameOf(u.type))
      .filter(Boolean)
      .slice(0, 8);
    const cellHtml = ({ icon, name }) => {
      const url = iconsApi && icon ? iconsApi.iconUrl(icon) : '';
      const inner = url
        ? `<img src="${url}" alt="" style="width:60px;height:60px;display:block">`
        : `<span>${String(name || '?').slice(0, 3).toUpperCase()}</span>`;
      return `<span title="${name || ''}" style="display:block;width:66px;height:66px;border:2px solid rgba(120,200,120,.8);background:rgba(8,20,10,.72);text-align:center;line-height:62px;font-size:14px;color:#fdf8d4;overflow:hidden">${inner}</span>`;
    };
    const iconStrip = cells.length
      ? `<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-60%) translateY(200px);pointer-events:none;text-align:center"><div style="color:#fdf8d4;letter-spacing:4px;font-size:16px;background:rgba(2,6,10,.85);border:1px solid rgba(195,171,2,.6);padding:6px 20px;margin-bottom:10px;display:inline-block">BASE LAYOUT</div><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;max-width:80vw">${cells.map(cellHtml).join('')}</div></div>`
      : '';
    // Flotas del planeta ~200px por encima del layout, imitando el original:
    // 3 paneles FLEET 1/2/3 (guarnición local + 2 en camino). La sim abstracta
    // solo da fuerza/dueño/ETA: no se inventan iconos de naves ni composición.
    const fleetSlot = (label, owner, count, sub) => {
      const col = (owner && (getFaction(owner) || {}).color) || '#5aa0ff';
      return `<div style="min-width:150px;background:rgba(2,6,10,.78);border:1px solid ${col}55;padding:8px 14px 4px;position:relative">` +
        `<div style="color:#fdf8d4;letter-spacing:1px;font-size:11px"><span style="color:${col}">●</span> ${owner || '—'}</div>` +
        `<div style="font-size:20px;color:#fdf8d4">×${count ?? '—'}</div>` +
        `<div style="color:#a99f78;font-size:10px">${sub || ''}</div>` +
        `<div style="text-align:center;color:#fdf8d4;letter-spacing:3px;font-size:12px;margin-top:4px;border-top:1px solid ${col}55;padding-top:2px">${label}</div></div>`;
    };
    const inbound = fd.conflict.inbound || [];
    const fleetsBox = (fd.military || inbound.length)
      ? `<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-60%) translateY(-310px);pointer-events:none;text-align:center">` +
        `<div style="display:flex;gap:10px;justify-content:center">` +
        fleetSlot('FLEET 1', fd.owner, fd.military ? fd.military.fleet : '—', 'guarnición local') +
        fleetSlot('FLEET 2', inbound[0]?.owner, inbound[0]?.strength, inbound[0] ? `ETA ${inbound[0].eta ?? '—'}d` : 'vacío') +
        fleetSlot('FLEET 3', inbound[1]?.owner, inbound[1]?.strength, inbound[1] ? `ETA ${inbound[1].eta ?? '—'}d` : 'vacío') +
        `</div></div>`
      : '';
    // Ficha inferior derecha estilo original: insignia, estación/nivel,
    // facción afín (mayor influencia ajena), terreno y defensas. El dossier
    // completo se despliega debajo con PLANET INFO.
    const topForeign = Object.entries(fd.influence.byFaction || {})
      .filter(([k, v]) => v > 0 && k !== fd.owner)
      .sort((a, b) => b[1] - a[1])[0];
    const afin = topForeign ? `${topForeign[0]} (${topForeign[1]} inf)` : (fd.diplomacy.allies[0] || '—');
    const shields = fd.military ? '◆'.repeat(Math.min(6, Math.max(0, fd.military.fort || 0))) || '—' : '—';
    // ORBITA solo donde estás: en el resto ni aparece el botón. VISITAR queda
    // como estaba (viaja + aterriza con el flujo normal).
    const here = zoomPlanet === current;
    const busyHud = traveling || pending || battleReturn;
    // Caja inferior derecha estilo original (compacta): insignia, estación y
    // nivel, facción afín, bonus, terreno y defensas. El dossier completo
    // (propietario, situación, flotas, suelo, guarnición, influencia y rutas)
    // se despliega bajo ella con PLANET INFO. Nada en el lateral.
    const fullRows = !zoomFull ? '' :
      `<div>Propietario: ${fd.ownerName || '—'} <span style="color:#a99f78">(${fd.ownerCategory || '—'} · ${fd.ownerTerritoryMode || '—'})</span></div>` +
      `<div>Situación: relación ${fd.playerRelationLabel} <span style="color:#a99f78">· acceso ${fd.access.canVisit ? 'abierto' : fd.access.reason} · ${fd.conflict.atWar ? 'EN GUERRA (' + fd.conflict.enemies.join(', ') + ')' : 'sin conflicto local'}</span></div>` +
      `<div>Flotas: guarnición ${fd.military ? fd.military.fleet : '—'} · fort ${fd.military ? fd.military.fort : '—'} · ingreso ${dd.income ?? '—'} c <span style="color:#a99f78">${fd.conflict.inboundFleets ? `· →${fd.conflict.inboundFleets} en camino` : ''}</span></div>` +
      `<div>Suelo: ${list(dd.groundNames)} · orbital: ${list(dd.orbitalNames)}</div>` +
      `<div>Guarnición: ${list(dd.garrisonNames)}</div>` +
      `<div style="color:#a99f78">Influencia: ${topInf} · presentes: ${pres}</div>` +
      `<div style="color:#a99f78">Hiperrutas (${fd.routes.count}): ${neigh.length ? neigh.join(' · ') : '—'}</div>`;
    zoomHud.innerHTML =
      `<div style="position:absolute;right:10px;bottom:12px;${ZBOX};min-width:260px;max-width:330px;max-height:calc(100% - 130px);overflow-y:auto;pointer-events:auto">` +
      `<div style="display:flex;align-items:center;gap:8px;background:rgba(20,20,24,.9);padding:4px 8px;margin:-8px -12px 8px"><span title="defensa" style="display:inline-block;min-width:22px;height:22px;border-radius:50%;background:#1a7a33;color:#fff;text-align:center;line-height:22px;font-size:12px">${fd.military ? fd.military.fort ?? '—' : '—'}</span><b>${fd.name}</b></div>` +
      `<div>${dd.stationName || 'Sin estación'}${dd.spaceLevel != null ? ` (Tier ${dd.spaceLevel})` : ''}</div>` +
      `<div style="color:#a99f78">Facción afín: ${afin}</div>` +
      `<div style="color:#a99f78">Bonus planetario: —</div>` +
      `<div style="color:#a99f78">Terreno: ${dd.terrain || '—'}</div>` +
      `<div style="color:#4f8fd0;letter-spacing:2px">${shields}</div>` +
      fullRows +
      `<button class="rpg-btn" data-z="info" style="width:100%;margin-top:6px;padding:6px 0;border:1px solid rgba(240,210,74,.8);background:rgba(20,18,8,.9);color:#fdf8d4;cursor:pointer;letter-spacing:2px">PLANET INFO</button></div>` +
      `<div style="position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;gap:8px;pointer-events:auto">` +
      `<button class="rpg-btn" data-z="land" style="padding:8px 22px;border:1px solid rgba(240,210,74,.8);background:rgba(20,18,8,.9);color:#fdf8d4;cursor:pointer;letter-spacing:2px">VISITAR</button>` +
      (here ? `<button class="rpg-btn" data-z="orbit" style="padding:8px 22px;border:1px solid rgba(79,210,255,.6);background:rgba(20,18,8,.9);color:#fdf8d4;cursor:pointer;letter-spacing:2px" ${busyHud ? 'disabled' : ''}>ORBITA</button>` : '') +
      `<button class="rpg-btn" data-z="out" style="padding:8px 22px;border:1px solid rgba(195,171,2,.4);background:rgba(20,18,8,.9);color:#fdf8d4;cursor:pointer;letter-spacing:2px">ALEJAR</button></div>` +
      (!here ? `<div style="position:absolute;left:50%;bottom:64px;transform:translateX(-50%);color:#a99f78;font-size:11px;pointer-events:none;white-space:nowrap">Estás en ${(galaxy.planets[current] || {}).name || '—'}: aquí no hay botón ORBITA</div>` : '') +
      fleetsBox +
      iconStrip;
    zoomHud.style.display = 'block';
    zoomHud.querySelector('[data-z="land"]')?.addEventListener('click', () => {
      dest = zoomPlanet;
      land();
    });
    zoomHud.querySelector('[data-z="orbit"]')?.addEventListener('click', () => {
      orbit().catch(e => console.warn('órbita:', e?.message || e));
    });
    zoomHud.querySelector('[data-z="out"]')?.addEventListener('click', () => {
      try { view.zoomOut(); } catch { zoomed = false; zoomPlanet = -1; render(); }
    });
    zoomHud.querySelector('[data-z="info"]')?.addEventListener('click', () => {
      zoomFull = !zoomFull;
      render();
    });
  }

  // Menú ingame (Escape en reposo): continuar, guardar y volver al menú.
  let menuOpen = false;
  const menu = el('div', '');
  menu.style.cssText = 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(1,3,7,.82);z-index:10';
  menu.innerHTML =
    `<div class="rpg-menu-native"><div class="rpg-title">Main menu</div>` +
    `<div class="rpg-sub">Galaxy Mode · pausa</div>` +
    `<div class="rpg-stack">` +
    `<button class="rpg-btn" data-a="resume">Resume</button>` +
    `<button class="rpg-btn" data-a="save">Save game</button>` +
    `<button class="rpg-btn" data-a="quit">Quit to main menu</button></div>` +
    `<div class="rpg-note" data-a="note"></div></div>`;
  stage.appendChild(menu);
  const openMenu = () => {
    if (traveling || pending) return; // el viaje y el abordaje no se pausan desde aquí
    menuOpen = true;
    menu.style.display = 'flex';
  };
  const closeMenu = () => {
    menuOpen = false;
    menu.style.display = 'none';
  };
  menu.querySelector('[data-a="resume"]')?.addEventListener('click', closeMenu);
  menu.querySelector('[data-a="save"]')?.addEventListener('click', () => {
    persistPilot();
    persistSim();
    const note = menu.querySelector('[data-a="note"]');
    if (note) note.textContent = 'Partida guardada.';
  });
  menu.querySelector('[data-a="quit"]')?.addEventListener('click', () => {
    persistPilot();
    persistSim();
    location.href = 'play.html';
  });
  window.addEventListener(
    'keydown',
    e => {
      if (e.code === 'Escape' && menuOpen) {
        e.stopPropagation();
        closeMenu();
      }
    },
    true
  );

  // canTravel(): punto único de reglas HITO 9 sobre rutas OFICIALES.
  function canTravel(from, to) {
    if (traveling || pending) return { ok: false, reason: 'ya en tránsito' };
    if ((pilot.player?.health ?? 100) <= 0) return { ok: false, reason: 'nave inutilizada: repárate antes de saltar' };
    if ((pilot.missions?.active || []).length) return { ok: false, reason: 'contratos activos: termínalos antes de saltar (pertenecen a este planeta)' };
    const plan = planVoyage({ galaxy, sim, pilot, faction, from, to, path: findPath(galaxy, from, to) });
    // Hook de pruebas (?fuel=inf): salta solo el requisito de combustible.
    if (!plan.ok && freeFuel && /combustible/.test(plan.reason || '')) return { ...plan, ok: true };
    return plan;
  }

  const ownerNameAt = idx => {
    const p = galaxy.planets[idx];
    if (!p) return 'desconocido';
    if (sim) {
      const key = String(p.type?.name || p.name || '').toUpperCase();
      const s = sim.planets?.find(q => String(q.id).toUpperCase() === key);
      if (s?.owner) return s.owner;
    }
    return p.owner || 'desconocido';
  };
  // Mapa del duelo: el Space_Tactical_Map propio del planeta (como la campaña),
  // si no el nombre del mundo, si no la arena. Nada inventado.
  const duelMapFor = idx => {
    const p = galaxy.planets[idx];
    try {
      const m = p?.type?.str?.('Space_Tactical_Map').trim();
      if (m) return m;
    } catch {
      /* sin campo: nombre */
    }
    return p?.name || VOYAGE_MAP;
  };

  // Tu caza y el interceptor como APARATOS sueltos (1 contra 1 real): el ala
  // de la creación es un escuadrón; su primer Squadron_Units es tu nave.
  // El motor genera un escuadrón de un solo aparato con IA completa.
  // Caza suelto y capaz de disparar para el duelo: el ala de la creación es
  // un escuadrón; se baja a su primer aparato con modelo espacial. Artillado
  // = hardpoint con proyectil (cañón de verdad) o, en su defecto, evento de
  // fuego propio. Los exploradores sin cañones quedan fuera del duelo.
  const craftOf = wing => {
    try {
      const t = db.type(wing);
      return (
        (t?.list?.('Squadron_Units') || []).map(n => db.type(n)).find(c => c?.str?.('Space_Model_Name')) ||
        (t?.str?.('Space_Model_Name') ? t : null)
      );
    } catch {
      return null;
    }
  };
  const craftGuns = craft => {
    try {
      const list = craft?.list?.('HardPoints') || [];
      return list
        .map(n => ({ name: n, hp: db.hardpoint(n) }))
        .filter(({ hp }) => hp && db.type(hp.str('Fire_Projectile_Type')))
        .map(({ name, hp }) => ({ name, proj: hp.str('Fire_Projectile_Type'), sfx: hp.str('Fire_SFXEvent') }));
    } catch {
      return [];
    }
  };
  const duelCraftOf = (wing, armedOnly = true) => {
    const craft = craftOf(wing);
    if (!craft) return null;
    if (!armedOnly) return craft.name;
    if (craftGuns(craft).length) return craft.name;
    if (craft.str('SFXEvent_Fire')) return craft.name; // evento propio aunque el casco no liste bocas
    return null;
  };

  const enemyAtLeg = leg => {
    if (ownerNameAt(leg.b) !== faction) return ownerNameAt(leg.b);
    if (ownerNameAt(leg.a) !== faction) return ownerNameAt(leg.a);
    return 'Pirates';
  };

  function refuel(units) {
    const cost = refuelCost(units);
    if ((pilot.player?.credits || 0) < cost) return false;
    pilot.player.credits -= cost;
    addFuel(pilot, units);
    persistPilot();
    render();
    return true;
  }

  function render() {
    try { view.setCurrent(current); } catch { /* marcador opcional */ }
    const c = planetInfo(galaxy, sim, current);
    const d = dest >= 0 ? planetInfo(galaxy, sim, dest) : null;
    const check = d ? canTravel(current, dest) : null;
    const ownerName = i => owners.get(i) ?? galaxy.planets[i]?.owner ?? '—';
    // La ficha vive en el overlay 3D; aquí solo selección + acciones gateadas.
    // FASE 5: panel RPG del planeta seleccionado (raycaster → onSelect → dest).
    const focusDetail = d?.details || c?.details || null;
    const focusBox = (() => {
      if (!focusDetail) return '';
      const fd = getPlanetDetails(galaxy, sim, pilot, focusDetail.index, owners);
      if (!fd) return '';
      const hasActive = (pilot.missions?.active || []).length > 0;
      const { actions, notes } = availablePlanetActions({ detail: fd, dest, travelCheck: (fd.index === dest ? check : null), traveling, pending, hasActiveMissions: hasActive });
      const btn = a => `<button class="rpg-btn" data-planet-a="${a.id}" ${a.enabled ? '' : 'disabled'}>${a.label}</button>${a.enabled || !a.reason ? '' : ` <span class="rpg-dim">${a.reason}</span>`}`;
      return `<div class="rpg-section">Planeta seleccionado: ${fd.name}</div>` +
        `<div class="rpg-dim">La ficha completa está en la vista 3D (doble clic para acercar).</div>` +
        `<div class="rpg-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">${actions.map(btn).join('')}</div>` +
        (notes.length ? `<div class="rpg-dim">${notes.join('<br>')}</div>` : '');
    })();
    const direct = d ? (hasDirectRoute(galaxy, current, dest) ? 'directa' : check?.ok ? `${check.legs.length} saltos · ${check.etaDays} días · ${check.fuel} ⛽` : 'sin ruta') : '—';
    const legs = check?.ok
      ? check.legs.map((l, i) => `<div>· ${galaxy.planets[l.a].name} → ${galaxy.planets[l.b].name} <span class="rpg-dim">(${l.official ? 'oficial' : 'motor'}${l.route ? ' · ' + l.route : ''} · ${legDays(l)}d)</span></div>`).join('')
      : '';
    const danger = check?.ok && check.danger?.length
      ? `<div class="rpg-dim" style="color:#ff9a2a">Peligro: ${check.danger.map(x => x.planet).join(', ')} (territorio en guerra: intercepción probable)</div>`
      : '';
    const intercept = pending
      ? `<div class="rpg-section">Intercepción</div><div><b>${pending.enemy}</b> en ${galaxy.planets[pending.leg.a].name} → ${galaxy.planets[pending.leg.b].name}<br><span class="rpg-dim">${eventText(pending.event)} ¿Abordas o lo resuelves en automático?</span></div>` +
        `<div class="rpg-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">` +
        `<button class="rpg-btn" data-a="board">⚔ Duelo 1v1 (táctica)</button>` +
        `<button class="rpg-btn" data-a="auto">Auto-resolver</button></div>`
      : '';
    const fuel = freeFuel ? '∞ (test)' : fuelOf(pilot);
    const hull = pilot.player?.health ?? '?';
    const credits = pilot.player?.credits ?? '?';
    const battle = battleReturn
      ? `<div class="rpg-section">Batalla pendiente</div><div><span class="rpg-dim">Abordaje ${battleReturn.missionId} sin resultado: la batalla no ha informado todavía.</span></div>` +
        `<div class="rpg-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">` +
        `<button class="rpg-btn" data-a="rebattle">Volver a la batalla</button>` +
        `<button class="rpg-btn" data-a="dropbattle">Descartar (abortar tramo)</button></div>`
      : '';
    try {
      say(
      `<div class="rpg-h2">Galaxy Mode · mapa original</div><div class="rpg-dim">${galaxy.campaign?.name || ''}</div>` +
        `<div class="rpg-section">Piloto</div><div><b>${pilot.player?.name || 'Pilot'}</b> <span class="rpg-dim">${faction} · ${credits} c · ⛽ ${fuel} · casco ${hull} · ${pilotNote}</span></div>` +
        `<div class="rpg-section">Origen</div><div><b>${c ? c.name : '—'}</b> <span class="rpg-dim">${c ? c.id : ''} · dueño ${ownerName(current)}</span></div>` +
        `<div class="rpg-section">Destino</div><div>${d ? `<b>${d.name}</b> <span class="rpg-dim">${d.id} · dueño ${ownerName(dest)} · ${d.sim ? `flota ${d.sim.fleet} · fort ${d.sim.fort}` : ''} · ${d.routes} rutas oficiales</span>` : '<span class="rpg-dim">clica un planeta (no conquista, solo fija destino)</span>'}</div>` +
        focusBox +
        `<div class="rpg-section">Ruta</div><div>${d ? direct : '—'}</div>${legs}${danger}` +
        (check && !check.ok ? `<div class="rpg-dim" style="color:#ff8a8a">${check.reason}</div>` : '') +
        intercept +
        battle +
        `<div class="rpg-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0">` +
        `<button class="rpg-btn" data-a="travel" ${check?.ok ? '' : 'disabled'}>Viajar</button>` +
        `<button class="rpg-btn" data-a="fuel">+10 ⛽ (${refuelCost(10)}c)</button>` +
        `<button class="rpg-btn" data-a="freefuel">+50 ⛽ gratis (test)</button>` +
        `<button class="rpg-btn" data-a="freerepair">Reparar gratis (test)</button>` +
        `<button class="rpg-btn" data-a="here">Estoy aquí</button>` +
        `<button class="rpg-btn" data-a="clear">Limpiar destino</button>` +
        `<button class="rpg-btn" data-a="land">Aterrizar</button>` +
        `<button class="rpg-btn" data-a="menu">Menú (Esc)</button></div>` +
        (voyageLog.length ? `<div class="rpg-section">Bitácora</div>` + voyageLog.slice(-5).reverse().map(t => `<div class="rpg-dim">· ${t}</div>`).join('') : '') +
        `<div class="rpg-dim"> Día ${sim ? sim.day : '—'} · ${galaxy.planets.filter(p => !p.background).length} mundos · ${galaxy.routes.length} hiperrutas originales · ${VOYAGE_SPEED}u/día` +
        (missing.length ? `<br>Fallbacks: ${missing.length} mundos sin estado RPG usan dueño de campaña (${fallbacks[0]?.planet || ''}…)` : '') +
        `<br><a href="rpg.html?galaxy=1" style="color:#4fd2ff">vista texto Hito 6</a></div>`
      );
    } catch (e) {
      console.warn('panel lateral:', e?.message || e);
      try {
        side.innerHTML =
          `<div class="rpg-h2">Galaxy Mode · mapa original</div>` +
          `<div style="background:rgba(60,0,0,.9);border:1px solid #ff6a55;color:#fff;padding:8px;margin-top:8px">Error dibujando el panel: ${String(e?.message || e).slice(0, 200)}<br><span style="color:#a99f78">Abre la consola (F12) y copia el error.</span></div>`;
      } catch { /* nada */ }
    }
    side.querySelector('[data-a="travel"]')?.addEventListener('click', travel);
    side.querySelector('[data-a="fuel"]')?.addEventListener('click', () => refuel(10));
    side.querySelector('[data-a="freefuel"]')?.addEventListener('click', () => {
      addFuel(pilot, 50);
      voyageLog.push('Recarga de pruebas: +50 ⛽ gratis');
      persistPilot();
      render();
    });
    side.querySelector('[data-a="freerepair"]')?.addEventListener('click', () => {
      pilot.player ||= {};
      pilot.player.health = pilot.player.maxHealth ?? 100;
      voyageLog.push('Reparación de pruebas: casco al máximo gratis');
      persistPilot();
      render();
    });
    side.querySelector('[data-a="here"]')?.addEventListener('click', () => {
      if (view.selected >= 0) {
        current = view.selected;
        render();
      }
    });
    side.querySelector('[data-a="clear"]')?.addEventListener('click', () => {
      dest = -1;
      render();
    });
    side.querySelector('[data-a="land"]')?.addEventListener('click', land);
    // FASE 5: acciones del panel de planeta (mismos handlers, sin duplicar).
    side.querySelector('[data-planet-a="travel"]')?.addEventListener('click', travel);
    side.querySelector('[data-planet-a="land"]')?.addEventListener('click', land);
    side.querySelector('[data-planet-a="focus"]')?.addEventListener('click', () => {
      const i = d?.details?.index ?? c?.details?.index ?? -1;
      if (i >= 0) {
        view.focusPlanet(i);
        render();
      }
    });
    side.querySelector('[data-planet-a="clear"]')?.addEventListener('click', () => {
      dest = -1;
      render();
    });
    side.querySelector('[data-a="menu"]')?.addEventListener('click', () => {
      if (menuOpen) closeMenu();
      else openMenu();
    });
    side.querySelector('[data-a="board"]')?.addEventListener('click', board);
    side.querySelector('[data-a="auto"]')?.addEventListener('click', autoResolve);
    side.querySelector('[data-a="rebattle"]')?.addEventListener('click', () => {
      if (!battleReturn) return;
      const { missionId, intent } = battleReturn;
      intent.ship = duelCraftOf(intent.ship) || intent.ship;
      intent.eship = duelCraftOf(intent.eship) || intent.eship;
      location.href = buildDuelUrl({
        missionId, ship: intent.ship, eship: intent.eship,
        faction: intent.faction, enemy: intent.enemy,
        map: duelMapFor(intent.leg.a),
        returnUrl: `rpg.html?${query.toString()}`
      });
    });
    side.querySelector('[data-a="dropbattle"]')?.addEventListener('click', () => {
      if (!battleReturn) return;
      try {
        clearIntent(window.localStorage, battleReturn.missionId);
      } catch {
        /* nada */
      }
      voyageLog.push(`Abordaje ${battleReturn.missionId} descartado: repliegue a ${galaxy.planets[battleReturn.intent.currentPos]?.name || 'origen'}`);
      current = battleReturn.intent.currentPos;
      dest = battleReturn.intent.to;
      battleReturn = null;
      render();
    });
    // Overlay sobre la vista 3D en zoom cercano (estilo original).
    try {
      renderZoomHud();
    } catch (e) {
      console.warn('zoom hud:', e?.message || e);
      try {
        zoomHud.style.display = 'block';
        zoomHud.innerHTML =
          `<div style="position:absolute;left:10px;top:10px;background:rgba(60,0,0,.9);border:1px solid #ff6a55;color:#fff;padding:8px 12px;max-width:420px;pointer-events:auto">` +
          `Error dibujando la vista del planeta: ${String(e?.message || e).slice(0, 200)}<br><span style="color:#a99f78">Abre la consola (F12) y copia el error para diagnosticarlo.</span></div>`;
      } catch { /* nada */ }
    }
  }

  function logSim(kind, text) {
    if (!sim) return;
    sim.log = sim.log || [];
    sim.log.push({ day: sim.day, kind, text });
    if (sim.log.length > 200) sim.log.splice(0, sim.log.length - 200);
  }

  // Órbita libre: vuelo en solitario con tu caza sobre el planeta con zoom
  // (simulador espacial, sin enemigos de momento). No suspende el viaje:
  // requiere estar en reposo; al volver todo sigue igual.
  async function orbit() {
    if (traveling || pending || battleReturn) {
      render();
      return;
    }
    const idx = zoomPlanet >= 0 ? zoomPlanet : current;
    const P = galaxy.planets[idx];
    if (!P || P.background) {
      render();
      return;
    }
    let ship = pilot.flags?.ship || null;
    const shipLog = [`ala de ficha: ${ship || '(vacía)'}`];
    // Se mandan ala Y aparato: el arranque usa el primero que exista de
    // verdad en los datos (shipsOf). Así un nombre cambiado de parche no te
    // deja a pie en la pantalla de despliegue.
    let wing = ship;
    try {
      const { listStarterWings } = await import('./galaxy-create.js');
      if (!wing) {
        const canon = getPlayerFactionId(pilot) || faction || 'Empire';
        wing = (await listStarterWings(engineShipFactionOf(canon) || canon).catch(() => []))[0]?.type || null;
        shipLog.push(`sin caza en ficha: excedente ${wing || '(vacío)'}`);
      }
      if (wing) {
        ship = duelCraftOf(wing) || duelCraftOf(wing, false) || null;
        if (ship) shipLog.push(`aparato: ${ship}`);
        try {
          const { shipsOf } = await import('../game/instantbattle.js');
          const ok = n => n && db.type(n) && shipsOf(db.type(n)).length;
          if (ship && !ok(ship)) {
            shipLog.push(`aparato no desplegable: ${ship}`);
            ship = null;
          }
          if (!ship && ok(wing)) {
            ship = wing;
            shipLog.push(`ala desplegable tal cual: ${ship}`);
          } else if (!ship) shipLog.push(`ala no desplegable: ${wing}`);
        } catch {
          ship = ship || wing;
          shipLog.push(`sin verificación: ${ship}`);
        }
      }
      console.log('[orbit ship]', shipLog.join(' · '));
    } catch (e) {
      console.warn('[orbit ship]', ...shipLog, `fallo: ${e?.message || e}`);
    }
    if (!ship) {
      voyageLog.push(`Sin caza disponible para órbita (${shipLog.join(' · ')})`);
      render();
      return;
    }
    // Equipos reales del motor; la estación EXACTA del planeta (tipo de la
    // campaña) la coloca main.js en la ranura de su dueño. Si el planeta es
    // del jugador, su propia estación sirve de hangar; si no, la verás (y
    // su actitud depende de las relaciones reales: mira antes el panel).
    const owner = owners.get(idx) ?? P.owner ?? null;
    const pTeam = teamFactionOf(getPlayerFactionId(pilot) || faction);
    const ownerReal = teamFactionOf(owner);
    const oTeam = ownerReal === pTeam ? 'Neutral' : ownerReal;
    const stName = P.station?.name || (typeof P.station === 'string' ? P.station : '') || '';
    const missionId = orbitId(sim?.seed || 1, sim?.day || 0, idx);
    const returnUrl = `rpg.html?${query.toString()}`;
    const url = buildOrbitUrl({
      missionId,
      ship,
      wing,
      faction: pTeam,
      enemy: oTeam,
      station: stName,
      sowner: ownerReal,
      map: duelMapFor(idx),
      returnUrl
    });
    voyageLog.push(`Órbita sobre ${P.name}: vuelo libre con ${ship}${stName ? ` · estación ${stName}` : ' · sin estación'}`);
    if (stName) voyageLog.push('Para entrar en un hangar: vuela despacio a su interior y pulsa E sobre pista libre');
    persistPilot();
    persistSim();
    location.href = url;
  }

  async function travel() {
    const check = canTravel(current, dest);
    if (!check.ok) {
      render();
      return;
    }
    traveling = true;
    pending = null;
    render();
    hyperspace.style.display = 'flex';
    await runLegs(check.legs, 0, current, dest);
  }

  // Bucle de tramos con pausa táctica: los eventos abordables no se
  // auto-resuelven; el jugador elige batalla o automático.
  async function runLegs(legs, start, from0, to0) {
    for (let i = start; i < legs.length; i++) {
      const leg = legs[i];
      if (!freeFuel && !spendFuel(pilot, FUEL_PER_LEG)) {
        voyageLog.push(`Sin combustible en ${galaxy.planets[leg.a].name}: viaje abortado`);
        current = leg.a;
        break;
      }
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        if (view.disposed) return;
        view.setFleets([{ a: leg.a, b: leg.b, t: s / steps, owner: faction }]);
        await new Promise(r => setTimeout(r, 40));
      }
      try {
        if (sim) tickGalaxy(legDays(leg));
      } catch (e) {
        console.warn('sim no avanzó:', e.message);
      }
      const plan = planVoyage({ galaxy, sim, pilot, faction, from: from0, to: to0, path: { path: [from0, to0], legs } });
      const legDanger = plan.danger?.some(x => x.index === leg.a || x.index === leg.b);
      const destDanger = plan.danger?.some(x => x.index === to0);
      const rand = voyageRng(sim?.seed || seed, sim?.day || 0, from0, to0, i);
      const ev = rollLegEvent({ rand, legDanger, destDanger });
      if (ev.boardable) {
        // Pausa: ni días extra ni daño todavía; el abordaje lo decide.
        pending = { legs, i, from0, to0, leg, event: ev, enemy: enemyAtLeg(leg) };
        persistPilot();
        persistSim();
        hyperspace.style.display = 'none';
        view.setFleets([]);
        render();
        return;
      }
      const applied = applyLegEvent(pilot, ev);
      voyageLog.push(`${galaxy.planets[leg.a].name} → ${galaxy.planets[leg.b].name}: ${applied.note || eventText(ev)}`);
      logSim('rpg-voyage', `${galaxy.planets[leg.a].name}→${galaxy.planets[leg.b].name}: ${ev.kind}`);
      if (applied.days) {
        try {
          if (sim) tickGalaxy(applied.days);
        } catch {
          /* días extra del evento: opcionales */
        }
      }
      if (applied.aborted) {
        current = leg.a;
        finishTravel(from0, to0, true);
        return;
      }
      current = leg.b;
    }
    finishTravel(from0, to0, false);
  }

  function finishTravel(from0, to0, aborted) {
    view.setFleets([]);
    hyperspace.style.display = 'none';
    persistPilot();
    persistSim();
    traveling = false;
    pending = null;
    if (!aborted) {
      current = to0;
      voyageLog.push(`Llegada a ${galaxy.planets[to0].name} (día ${sim ? sim.day : '—'})`);
    }
    view.focusPlanet(current);
    render();
  }

  // Auto-resolver la intercepción en pausa con los números abstractos.
  async function autoResolve() {
    if (!pending) return;
    const { legs, i, from0, to0, leg, event } = pending;
    pending = null;
    hyperspace.style.display = 'flex';
    render();
    const applied = applyLegEvent(pilot, event);
    voyageLog.push(`${galaxy.planets[leg.a].name} → ${galaxy.planets[leg.b].name}: ${applied.note || eventText(event)} (auto)`);
    logSim('rpg-voyage', `${galaxy.planets[leg.a].name}→${galaxy.planets[leg.b].name}: ${event.kind}/auto`);
    if (applied.days) {
      try {
        if (sim) tickGalaxy(applied.days);
      } catch {
        /* nada */
      }
    }
    if (applied.aborted) {
      current = leg.a;
      finishTravel(from0, to0, true);
      return;
    }
    current = leg.b;
    await runLegs(legs, i + 1, from0, to0);
  }

  // Abordar: duelo 1 contra 1 con las naves reales (la tuya + interceptor
  // enemigo). Suspende el viaje, persiste la intención y navega a la batalla.
  // Al volver (resume=) el resultado decide si sigue o aborta.
  async function board() {
    if (!pending) return;
    const { legs, i, from0, to0, leg, enemy } = pending;
    // Tu caza (creación) + interceptor más barato del enemigo (reutiliza la
    // misma consulta que la creación; colonos = excedente rebelde).
    let ship = pilot.flags?.ship || null;
    let eship = null;
    const sfxLines = [];
    try {
      const { listStarterWings } = await import('./galaxy-create.js');
      const wingOf = async f => (await listStarterWings(f === 'Settlers' ? 'Rebel' : f).catch(() => []))[0]?.type || null;
      if (!ship) ship = await wingOf(faction);
      ship = duelCraftOf(ship, false);
      if (!ship) {
        voyageLog.push('Sin caza disponible: se auto-resuelve');
        await autoResolve();
        return;
      }
      if (!craftGuns(db.type(ship)).length && !db.type(ship)?.str?.('SFXEvent_Fire')) {
        voyageLog.push('Tu caza no lleva armas: se auto-resuelve');
        await autoResolve();
        return;
      }
      // Interceptor: el más barato CON cañones; si no hay ninguno, el más
      // barato con evento de fuego; nunca un desarmado. Recorre facciones.
      eship = null;
      for (const f of [enemy, 'Underworld', 'Empire', 'Rebel']) {
        const pool = await listStarterWings(f).catch(() => []);
        for (const pass of [true, false]) {
          for (const w of pool) {
            const crit = pass
              ? (c => craftGuns(c).length > 0)
              : (c => craftGuns(c).length > 0 || c.str('SFXEvent_Fire'));
            const t = db.type(w.type);
            const craft =
              (t?.list?.('Squadron_Units') || []).map(n => db.type(n)).find(c => c?.str?.('Space_Model_Name')) ||
              (t?.str?.('Space_Model_Name') ? t : null);
            if (craft && crit(craft)) {
              eship = craft.name;
              break;
            }
          }
          if (eship) break;
        }
        if (eship) break;
      }
      try {
        for (const [k, n] of [['ship', ship], ['eship', eship]]) {
          const t = db.type(n);
          const proj = db.type(t?.list?.('Projectile_Types')?.[0]);
          const guns = craftGuns(t).map(g => `${g.name}→${g.proj}`);
          sfxLines.push(`[duel sfx] ${k}=${n} typeFire=${t?.str?.('SFXEvent_Fire') || '(none)'} proj=${proj?.name || '(none)'} projFire=${proj?.str?.('SFXEvent_Fire') || '(none)'} guns=[${guns.join(',') || 'none'}]`);
        }
      } catch {}
      for (const line of sfxLines) {
        console.log(line);
        voyageLog.push(line);
      }
    } catch (e) {
      console.warn('alas no disponibles:', e.message);
    }
    if (!ship || !eship) {
      voyageLog.push('Sin cazas disponibles para el duelo: se auto-resuelve');
      await autoResolve();
      return;
    }
    const missionId = voyageId(sim?.seed || seed, sim?.day || 0, i);
    const params = new URLSearchParams(location.search);
    params.set('resume', missionId);
    const returnUrl = `rpg.html?${params.toString()}`;
    // La batalla se libra en el mapa táctico propio del mundo donde te
    // interceptan (su Space_Tactical_Map, como la campaña).
    const where = duelMapFor(leg.a);
    const battleUrl = buildDuelUrl({ missionId, ship, eship, faction, enemy, map: where, returnUrl });
    console.log('[duelo]', battleUrl);
    voyageLog.push(`Duelo: ${ship} vs ${eship} sobre ${where}`);
    const intent = {
      missionId, from: from0, to: to0, legs, legIndex: i,
      leg: { a: leg.a, b: leg.b, cost: leg.cost, route: leg.route || null, official: !!leg.official },
      faction, enemy, ship, eship, sfx: sfxLines, pilotSlot, slot, seed, currentPos: leg.a
    };
    try {
      persistPilot();
      persistSim();
      saveIntent(window.localStorage, intent);
    } catch (e) {
      voyageLog.push(`No se pudo suspender el viaje: ${e.message}`);
      render();
      return;
    }
    location.href = battleUrl;
  }

  // Aterrizar cierra el bucle con la slice 4: el piloto conserva todo y el
  // planeta destino arranca fresco (misiones activas reseteadas, historial kept).
  function land() {
    const idx = dest >= 0 ? dest : current;
    const p = galaxy.planets[idx];
    if (!p) return;
    if ((pilot.missions?.active || []).length) {
      voyageLog.push('Contratos activos: no puedes aterrizar en otro mundo con trabajo a medias');
      render();
      return;
    }
    const key = String(p.type?.name || p.name || '');
    let terrain = 'Unknown';
    try {
      terrain = p.type?.str?.('Terrain') || pilotTerrain(key) || 'Unknown';
    } catch {
      /* terreno desconocido: arid por defecto documentado */
    }
    const w = travelWorld({ id: key.toUpperCase(), name: p.name, terrain });
    let state;
    try {
      state = buildTravelState(pilot, w.seed, w.biome);
    } catch (e) {
      voyageLog.push(`Aterrizaje imposible: ${e.message}`);
      render();
      return;
    }
    persistPilot();
    const r = saveRpg(pilotSlot, state);
    if (!r.ok) {
      voyageLog.push(`Aterrizaje imposible: ${r.reason}`);
      render();
      return;
    }
    location.href = `rpg.html?planet=${w.seed}&biome=${w.biome}`;
  }

  function pilotTerrain(key) {
    if (!sim) return null;
    return sim.planets?.find(q => String(q.id).toUpperCase() === String(key).toUpperCase())?.terrain || null;
  }

  view.onSelect = i => {
    if (traveling || pending || battleReturn || menuOpen) return;
    if (i >= 0) dest = i;
    render();
  };
  // Doble zoom (doble clic / Enter): ficha del planeta estilo original.
  view.onZoom = (z, i) => {
    zoomed = !!z;
    if (z && i !== zoomPlanet) zoomFull = false;
    zoomPlanet = z ? i : -1;
    render();
  };
  view.onEscapeKey = () => {
    if (!menuOpen) openMenu();
  };

  // Vuelta de batalla táctica (resume=M-...-VOYn): el resultado decide.
  try {
    const resumeId = query.get('resume') || '';
    if (/^M-\d+-\d+-[A-Z0-9_]+$/.test(resumeId)) {
      const intent = loadIntent(window.localStorage, resumeId);
      if (intent && intent.to !== undefined && intent.leg) {
        intent.ship = duelCraftOf(intent.ship) || intent.ship;
        intent.eship = duelCraftOf(intent.eship) || intent.eship;
        for (const line of intent.sfx || []) voyageLog.push(line);
        current = intent.currentPos ?? current;
        dest = intent.to;
        const outcome = readVoyageOutcome(window.localStorage, resumeId);
        if (!outcome) {
          battleReturn = { missionId: resumeId, intent };
          voyageLog.push(`Vuelta de ${resumeId}: la batalla aún no informa. Vuelve o descarta.`);
        } else {
          consumeVoyageOutcome(window.localStorage, resumeId);
          clearIntent(window.localStorage, resumeId);
          const applied = applyVoyageOutcome(pilot, !!outcome.won);
          if (applied.won) {
            current = intent.leg.b;
            dest = intent.to;
            voyageLog.push(applied.note + ` Tramo ${galaxy.planets[intent.leg.a]?.name || ''} → ${galaxy.planets[intent.leg.b]?.name || ''} superado: pulsa Viajar para seguir.`);
          } else {
            current = intent.leg.a;
            dest = intent.to;
            voyageLog.push(applied.note);
          }
          logSim('rpg-voyage', `${resumeId}: ${outcome.won ? 'victoria' : 'derrota'} en abordaje`);
          persistPilot();
          persistSim();
        }
      } else if (resumeId) {
        voyageLog.push('Retorno sin viaje suspendido: nada que resolver.');
      }
    }
  } catch (e) {
    console.warn('resume de abordaje:', e.message);
  }

  view.focusPlanet(current);
  view.select(dest);
  render();

  // Testabilidad: exponer solo lectura para la consola de pruebas.
  view.rpg = { get current() { return current; }, get dest() { return dest; }, get pilot() { return pilot; }, get pending() { return pending; }, get zoomed() { return zoomed; }, get zoomPlanet() { return zoomPlanet; }, canTravel, travel, land, orbit, refuel, board, autoResolve, galaxy, sim };
  stage._galaxyView = view;
  window.__galaxyView = view;
}
