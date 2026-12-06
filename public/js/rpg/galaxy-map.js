// galaxy-map.js — Galaxy Mode con el mapa galáctico ORIGINAL + viaje HITO 9.
//
// Visor Three.js original con datos de startingGalaxy(); la sim RPG aporta
// dueños. Seleccionar informa y fija destino; nunca conquista.
// Viaje HITO 9 (rpg-core/voyage.js, puro y determinista): combustible en el
// inventario del piloto, duración por coste oficial del tramo, bloqueos de
// mundos enemigos fortificados, peligro por facción, e intercepciones /
// encuentros con resolución abstracta (sin motor de combate). Al llegar se
// puede aterrizar: buildTravelState() + rpg.html?planet= (cierra el bucle con
// la slice 4). Sin rutas inventadas, sin segundas galaxias.
import { GalaxyMapView } from '../game/galaxymap.js';
import { loadOriginalGalaxy, applySimToGalaxy, findPath, hasDirectRoute } from './galaxy-source.js';
import {
  FUEL_ITEM, FUEL_PER_LEG, START_FUEL, FUEL_PRICE, VOYAGE_SPEED,
  fuelOf, addFuel, spendFuel, refuelCost, legDays, voyageFuel, voyageDays,
  planVoyage, voyageRng, rollLegEvent, applyLegEvent, eventText
} from './rpg-core/voyage.js';
import { travelWorld, buildTravelState } from './rpg-core/travel.js';
import { createPlayer } from './rpg-core/player.js';
import {
  voyageId, buildDuelUrl, saveIntent, loadIntent, clearIntent, VOYAGE_MAP,
  applyVoyageOutcome, readOutcome as readVoyageOutcome, consumeOutcome as consumeVoyageOutcome
} from './missions/voyage-battle.js';

function el(tag, cls, html) {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (html !== undefined) d.innerHTML = html;
  return d;
}

function planetInfo(galaxy, sim, index) {
  const p = galaxy.planets[index];
  if (!p) return null;
  const key = String(p.type?.name || p.name || '').toUpperCase();
  const s = sim?.planets?.find(q => String(q.id).toUpperCase() === key);
  return {
    index,
    id: key,
    name: p.name,
    pos: p.pos,
    sim: s || null,
    routes: galaxy.routes.filter(r => r.a === index || r.b === index).length
  };
}

export async function mountGalaxyMap(root, query) {
  root.innerHTML = '';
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
    const [{ loadGalaxyData }, { createGalaxy }, simMod, persist] = await Promise.all([
      import('./galaxy-sim/data.js'),
      import('./galaxy-sim/model.js'),
      import('./galaxy-sim/sim.js'),
      import('./rpg-core/persist.js')
    ]);
    mods = { loadGalaxyData, createGalaxy, simMod, persist };
  } catch (e) {
    say(`<div class="rpg-h2">Galaxy no disponible</div><div>${e.message}</div>`);
    return;
  }
  const { loadGalaxyData, createGalaxy, simMod, persist } = mods;
  const { tickGalaxy, summarizeGalaxy, restoreGalaxy } = simMod;
  const { saveSlot, loadSlot, saveRpg, loadRpg } = persist;

  // 1. Galaxia ORIGINAL (IDs, coords, rutas) — nunca inventada.
  let orig;
  try {
    orig = await loadOriginalGalaxy(query.get('campaign') || '');
  } catch (e) {
    say(`<div class="rpg-h2">Sin datos del juego</div><div>${e.message}</div><div class="rpg-dim">Sirve con el juego montado (SWR_GAME). No se genera ninguna galaxia alternativa.</div>`);
    return;
  }
  const { galaxy, db } = orig;

  // 2. Sim RPG persistente (dueños dinámicos) sobre el mapa real.
  const seed = parseInt(query.get('galaxy-seed') || query.get('seed') || '1', 10);
  const slot = query.get('slot') || 'auto';
  const freeFuel = query.get('fuel') === 'inf'; // hook de pruebas: ⛽ ilimitado
  let sim = null;
  try {
    const skel = await loadGalaxyData();
    sim = createGalaxy(skel, Number.isFinite(seed) ? seed : 1);
    const validate = s => (s && s.version === 1 && Array.isArray(s.planets) ? { ok: true } : { ok: false, reason: 'bad shape' });
    const saved = loadSlot('swr-galaxy-save', slot, validate);
    if (saved.ok && saved.state.seed === sim.seed) {
      try {
        sim = restoreGalaxy(saved.state);
      } catch {
        /* partida guardada incompatible: se usa la nueva */
      }
    }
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
    const guestFaction = query.get('faction') || sim?.factions?.[0]?.id || 'Empire';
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

  // 4. Visor original con dueños = sim cuando existan, si no campaña.
  const { owners, missing, fallbacks } = applySimToGalaxy(galaxy, sim);
  const viewPlanets = galaxy.planets.map(p => ({ ...p, pos: [...p.pos] }));
  let view;
  try {
    view = new GalaxyMapView({
      container: stage,
      planets: viewPlanets,
      routes: galaxy.routes,
      lines: orig.data.lines,
      getOwner: p => owners.get(p.index) ?? p.owner ?? null
    });
    await view.init();
  } catch (e) {
    say(`<div class="rpg-h2">El visor no arrancó</div><div>${e.message}</div>`);
    return;
  }

  // Estado RPG de viaje (separado del visor: el visor nunca muta la sim).
  const faction = pilot.flags?.faction || query.get('faction') || sim?.factions?.[0]?.id || owners.get(0);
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
  const voyageLog = [];

  const persistSim = () => {
    if (!sim) return;
    try {
      const validate = s => (s && s.version === 1 && Array.isArray(s.planets) ? { ok: true } : { ok: false, reason: 'bad shape' });
      saveSlot('swr-galaxy-save', 1, slot, summarizeGalaxy(sim), validate);
      const next = applySimToGalaxy(galaxy, sim);
      view.setOwners(next.owners);
      for (const [k, v] of next.owners) owners.set(k, v);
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
    const c = planetInfo(galaxy, sim, current);
    const d = dest >= 0 ? planetInfo(galaxy, sim, dest) : null;
    const check = d ? canTravel(current, dest) : null;
    const ownerName = i => owners.get(i) ?? galaxy.planets[i]?.owner ?? '—';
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
    say(
      `<div class="rpg-h2">Galaxy Mode · mapa original</div><div class="rpg-dim">${galaxy.campaign?.name || ''}</div>` +
        `<div class="rpg-section">Piloto</div><div><b>${pilot.player?.name || 'Pilot'}</b> <span class="rpg-dim">${faction} · ${credits} c · ⛽ ${fuel} · casco ${hull} · ${pilotNote}</span></div>` +
        `<div class="rpg-section">Origen</div><div><b>${c ? c.name : '—'}</b> <span class="rpg-dim">${c ? c.id : ''} · dueño ${ownerName(current)}</span></div>` +
        `<div class="rpg-section">Destino</div><div>${d ? `<b>${d.name}</b> <span class="rpg-dim">${d.id} · dueño ${ownerName(dest)} · ${d.sim ? `flota ${d.sim.fleet} · fort ${d.sim.fort}` : ''} · ${d.routes} rutas oficiales</span>` : '<span class="rpg-dim">clica un planeta (no conquista, solo fija destino)</span>'}</div>` +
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
  }

  function logSim(kind, text) {
    if (!sim) return;
    sim.log = sim.log || [];
    sim.log.push({ day: sim.day, kind, text });
    if (sim.log.length > 200) sim.log.splice(0, sim.log.length - 200);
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
  view.rpg = { get current() { return current; }, get dest() { return dest; }, get pilot() { return pilot; }, get pending() { return pending; }, canTravel, travel, land, refuel, board, autoResolve, galaxy, sim };
  stage._galaxyView = view;
  window.__galaxyView = view;
}
