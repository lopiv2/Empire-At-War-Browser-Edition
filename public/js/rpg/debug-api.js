// SWR Debug API — HITO 0/9-lite. Solo lectura del núcleo + escrituras dev vía
// el pipeline de cheats existente. Sin modifies al núcleo, sin datos falsos:
// lo no implementado devuelve { ok:false, reason } en vez de inventar.
// Seguro en Node (sin top-level DOM): todo acceso a document/window es lazy.
const G = () => globalThis.game || null;

export const isDebugEnabled = () => {
  try {
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.has('debug') || q.has('05')) return true;
    const host = String(globalThis.location?.hostname || '');
    return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
  } catch {
    return false;
  }
};

export const modeOf = (game = G()) => {
  if (!game) return '';
  if (game.galaxy || game.galactic) return 'galactic';
  if (game.landBattle || (game.lookAt && game.world)) return 'land';
  if (game.world) return 'space';
  return '';
};

const safe = (v, depth = 3) => {
  const seen = new Set();
  const walk = (x, d) => {
    if (d < 0) return '…';
    if (x === null || x === undefined) return x;
    if (typeof x === 'number' || typeof x === 'string' || typeof x === 'boolean') return x;
    if (seen.has(x)) return '[circular]';
    if (Array.isArray(x)) {
      seen.add(x);
      return x.slice(0, 25).map(e => walk(e, d - 1));
    }
    if (typeof x === 'object') {
      seen.add(x);
      const out = {};
      for (const k of Object.keys(x).slice(0, 40)) {
        const e = x[k];
        if (typeof e === 'function') continue;
        if (e && typeof e === 'object' && (e.isVector3 || e.isMatrix4)) {
          out[k] = [e.x, e.y, e.z].filter(n => typeof n === 'number');
          continue;
        }
        out[k] = walk(e, d - 1);
      }
      return out;
    }
    return String(typeof x);
  };
  return walk(v, depth);
};

const netOf = game => !!(game?.net || game?.lock || game?.setup?.net);

export async function inspectGameState() {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game (open play.html with autostart)' };
  const mode = modeOf(game);
  const base = { ok: true, mode, networked: netOf(game), build: game.build || null };
  if (mode === 'galactic') {
    const g = game.galaxy;
    return {
      ...base,
      time: g.time || 0,
      fiscal: g.fiscal || null,
      planets: g.planets.length,
      fleets: g.fleets.length,
      routes: g.routes.length,
      players: g.players.map(p => ({ faction: p.faction, credits: Math.round(p.credits), tech: p.tech ?? null })),
      selected: game.selected ?? -1,
      me: game.localFaction ?? game.me ?? null
    };
  }
  const w = game.world;
  if (!w) return { ...base, reason: 'game has no world yet' };
  return {
    ...base,
    map: game.setup?.mapFile || game.mapFile || null,
    units: w.units?.length ?? null,
    squads: w.squads?.length ?? w.companies?.length ?? null,
    players: (w.players || []).map(p => ({ id: p.id, team: p.team, credits: p.credits ?? null })),
    seed: game.setup?.seed ?? null
  };
}

export async function inspectScene() {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const r = game.renderer;
  const info = r?.info
    ? {
        geometries: r.info.memory?.geometries,
        textures: r.info.memory?.textures,
        calls: r.info.render?.calls,
        tris: r.info.render?.triangles
      }
    : null;
  const w = game.world;
  const counts = {};
  for (const u of w?.units || []) {
    const n = u.type?.name || u.scriptType?.name || '?';
    counts[n] = (counts[n] || 0) + 1;
  }
  const top = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
  return { ok: true, mode: modeOf(game), renderer: info, unitTypes: top, unitCount: w?.units?.length ?? 0 };
}

const planetRef = (game, sel) => {
  if (modeOf(game) !== 'galactic') return { err: 'planet inspect needs galactic mode' };
  const g = game.galaxy;
  let p = null;
  if (typeof sel === 'number') p = g.planets[sel] || null;
  else if (typeof sel === 'string') p = g.planets.find(x => x.name === sel || x.type?.name === sel) || null;
  else p = g.planets[game.selected] || null;
  return { g, p };
};

export async function inspectPlanet(sel) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const { g, p, err } = planetRef(game, sel);
  if (err) return { ok: false, reason: err };
  if (!p) return { ok: false, reason: 'no planet selected', planets: g.planets.length };
  return {
    ok: true,
    index: g.planets.indexOf(p),
    name: p.name || p.type?.name,
    owner: p.owner,
    politicalOwner: p.politicalOwner ?? null,
    destroyed: !!p.destroyed,
    groundStructures: (p.groundStructures || []).map(s => s.type?.name),
    orbitalStructures: (p.orbitalStructures || []).map(s => s.type?.name),
    station: p.station?.name || null,
    garrison: (p.garrison || []).length,
    production: Object.fromEntries(Object.entries(p.production || {}).map(([k, v]) => [k, v.length])),
    routes: g.routes.filter(r => r.a === p.index || r.b === p.index).map(r => ({ to: r.a === p.index ? r.b : r.a, type: r.type?.name }))
  };
}

export async function inspectTerrain(x, y) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const world = game.world;
  const T = world?.terrain || game.map?.terrain;
  if (!T) return { ok: false, reason: 'no terrain loaded (land battle only)' };
  const [{ heightAt }, { surfaceAt, SURFACES }] = await Promise.all([import('../game/terrain.js'), import('../game/landsurface.js')]);
  const px = x ?? (T.size * 20) / 2,
    py = y ?? (T.size * 20) / 2;
  let h = null,
    s = null;
  try {
    h = heightAt(T, px, py);
    s = surfaceAt(T, px, py);
  } catch (e) {
    return { ok: false, reason: 'height query failed: ' + e.message };
  }
  return {
    ok: true,
    x: px,
    y: py,
    height: h,
    surface: s,
    surfaceName: SURFACES[s] ?? s,
    size: T.size,
    water: T.water ? { on: !!T.water.on, level: T.water.level, mode: T.water.mode } : null,
    layers: T.layers.length
  };
}

export async function inspectShip(sel) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const w = game.world;
  const list = [...(w?.units || []), ...(w?.squads || [])].filter(e => e && !e.dead);
  if (!list.length) return { ok: false, reason: 'no live units' };
  let u = null;
  if (typeof sel === 'number') u = list.find(e => e.id === sel) || list[sel] || null;
  else if (typeof sel === 'string') u = list.find(e => e.type?.name === sel) || null;
  else u = (game.ui?.selection || [])[0] || list[0];
  if (!u) return { ok: false, reason: 'unit not found', live: list.length };
  const hp = u.hardpoints || [];
  return {
    ok: true,
    id: u.id ?? null,
    type: u.type?.name || u.scriptType?.name || '?',
    owner: u.player?.faction ?? u.side ?? u.owner ?? null,
    pos: u.x !== undefined ? { x: Math.round(u.x), y: Math.round(u.y), z: Math.round(u.z || 0) } : null,
    health: u.health ?? null,
    maxHealth: u.maxHealth ?? null,
    shield: u.shield ?? null,
    hardpoints: hp.map(h => ({ type: h.type?.name || null, alive: !!h.alive, health: h.health ?? null })),
    order: u.order ? { kind: u.order.kind } : null,
    selection: (game.ui?.selection || []).length
  };
}

export async function inspectFaction(name) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  if (modeOf(game) !== 'galactic') {
    const w = game.world;
    const owners = new Map();
    for (const u of [...(w?.units || []), ...(w?.squads || [])]) {
      const k = String(u.player?.faction ?? u.side ?? u.owner ?? '?');
      owners.set(k, (owners.get(k) || 0) + 1);
    }
    return { ok: true, mode: modeOf(game), owners: Object.fromEntries(owners) };
  }
  const g = game.galaxy;
  const who = name || game.localFaction || game.me;
  const player = g.players.find(p => p.faction === who);
  if (!player) return { ok: false, reason: 'unknown faction', factions: g.players.map(p => p.faction) };
  const planets = g.planets.filter(p => p.owner === who);
  return {
    ok: true,
    faction: who,
    credits: Math.round(player.credits),
    tech: player.tech ?? null,
    planets: planets.length,
    planetNames: planets.slice(0, 30).map(p => p.name || p.type?.name),
    fleets: g.fleets.filter(f => f.owner === who).length,
    creditCap: null
  };
}

export async function inspectEconomy() {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  if (modeOf(game) !== 'galactic') return { ok: false, reason: 'economy inspect needs galactic mode' };
  const { playerIncome, fiscalCycleSeconds } = await import('../game/galacticeconomy.js');
  const g = game.galaxy;
  const rows = g.players.map(p => ({
    faction: p.faction,
    credits: Math.round(p.credits),
    incomePerCycle: Math.round(playerIncome(g, p.faction))
  }));
  return { ok: true, fiscalCycleSeconds: fiscalCycleSeconds(), time: g.time || 0, fiscal: g.fiscal || null, rows };
}

export async function inspectPerformance() {
  const game = G();
  const r = game?.renderer;
  const mem = performance.memory
    ? { usedMB: Math.round(performance.memory.usedJSHeapSize / 1048576), totalMB: Math.round(performance.memory.totalJSHeapSize / 1048576) }
    : null;
  return {
    ok: true,
    fps: null,
    jsHeap: mem,
    drawCalls: r?.info?.render?.calls ?? null,
    triangles: r?.info?.render?.triangles ?? null,
    geometries: r?.info?.memory?.geometries ?? null,
    textures: r?.info?.memory?.textures ?? null,
    isolated: !!globalThis.crossOriginIsolated
  };
}

export async function captureScreenshot(maxW = 640) {
  try {
    const cv = document.querySelector('canvas');
    if (!cv) return { ok: false, reason: 'no canvas found' };
    const out = document.createElement('canvas');
    const k = Math.min(1, maxW / cv.width);
    out.width = Math.max(1, Math.round(cv.width * k));
    out.height = Math.max(1, Math.round(cv.height * k));
    out.getContext('2d').drawImage(cv, 0, 0, out.width, out.height);
    return { ok: true, dataUrl: out.toDataURL('image/jpeg', 0.7), width: out.width, height: out.height };
  } catch (e) {
    return { ok: false, reason: 'screenshot failed: ' + e.message };
  }
}

const sendCheat = (game, mode, order) => {
  if (mode === 'galactic') return game.order({ c: 'cheat', ...order });
  return game.command({ c: 'cheat', ...order });
};

export async function spawnShip(typeName, count = 1) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const mode = modeOf(game);
  if (!mode) return { ok: false, reason: 'game not ready' };
  const { cheatsAllowed } = await import('../game/cheats.js');
  if (!cheatsAllowed(game.setup, netOf(game))) return { ok: false, reason: 'cheats off (multiplayer needs host Cheats on)' };
  const n = Math.max(1, Math.min(50, Math.floor(count) || 1));
  const type = String(typeName || '').trim();
  if (!type) return { ok: false, reason: 'usage: spawnShip("TIE_Fighter_Squadron", 2)' };
  const order = { k: 'spawn', type, n };
  if (mode === 'galactic') {
    const idx = game.selected ?? -1;
    const planet = game.galaxy.planets[idx];
    if (!planet) return { ok: false, reason: 'select one of your planets first' };
    order.p = idx;
    sendCheat(game, mode, order);
    return { ok: true, mode, type, count: n, planet: planet.name || planet.type?.name };
  }
  sendCheat(game, mode, order);
  return { ok: true, mode, type, count: n, where: 'reinforcement pool' };
}

export const spawnNPC = (typeName, count = 1) => spawnShip(typeName, count);

export async function teleportPlayer(x, y) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  if (modeOf(game) !== 'land') return { ok: false, reason: 'teleport works in land battles with a shooter avatar' };
  const world = game.world;
  const shooter = world.shooter || game.shooter;
  if (!shooter || !shooter.pos) return { ok: false, reason: 'no shooter avatar in this battle' };
  if (!Number.isFinite(+x) || !Number.isFinite(+y)) return { ok: false, reason: 'usage: teleportPlayer(x, y)' };
  const { heightAt } = await import('../game/terrain.js');
  const z = heightAt(world.terrain, +x, +y) + 5;
  shooter.pos.set(+x, +y, z);
  return { ok: true, x: +x, y: +y, z: Math.round(z) };
}

export async function setPlanetOwner(planetSel, faction) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  if (modeOf(game) !== 'galactic') return { ok: false, reason: 'needs galactic mode' };
  if (netOf(game)) return { ok: false, reason: 'disabled in multiplayer (would desync)' };
  const { g, p } = planetRef(game, planetSel);
  const who = faction || game.localFaction || game.me;
  if (!p) return { ok: false, reason: 'planet not found' };
  if (!g.players.some(x => x.faction === who)) return { ok: false, reason: 'unknown faction', factions: g.players.map(x => x.faction) };
  const before = p.owner;
  p.owner = who;
  p.politicalOwner = who;
  try {
    game.mergeFleets?.();
    game.galacticBattleChanged?.();
  } catch {}
  return { ok: true, planet: p.name || p.type?.name, before, after: who, note: 'dev-only direct mutation' };
}

export async function generateMission() {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  const ctx = await inspectGameState();
  return { ok: false, reason: 'mission generator not implemented yet (HITO-7)', context: ctx };
}

export async function advanceSimulation(seconds = 45) {
  const game = G();
  if (!game) return { ok: false, reason: 'no live game' };
  if (modeOf(game) !== 'galactic') return { ok: false, reason: 'advance works in galactic mode (battles run in realtime)' };
  if (netOf(game)) return { ok: false, reason: 'disabled in multiplayer (would desync)' };
  const { stepIncome } = await import('../game/galacticeconomy.js');
  const s = Math.max(1, Math.min(3600, +seconds || 45));
  const payments = stepIncome(game.galaxy, s);
  game.budgetCreditChange?.();
  return { ok: true, advancedSeconds: s, payments };
}

export const SWRDebug = {
  isDebugEnabled,
  modeOf,
  inspectGameState,
  inspectScene,
  inspectPlanet,
  inspectTerrain,
  inspectShip,
  inspectFaction,
  inspectEconomy,
  inspectPerformance,
  captureScreenshot,
  spawnShip,
  spawnNPC,
  teleportPlayer,
  setPlanetOwner,
  generateMission,
  advanceSimulation
};

globalThis.SWRDebug = SWRDebug;
