// galaxy-source.js — FASE 3: unificar datos de la galaxia (Hito 8.x).
//
// Fuente canónica: identificadores, coordenadas, rutas y facciones del motor
// original vía loadCampaignData() + startingGalaxy(). La sim RPG aporta solo
// estado dinámico (dueños, flotas abstractas, día). Nunca se inventan rutas
// ni dueños oficiales: lo que falta se marca como fallback explícito.
//
// Matching: sim.id (Planets.xml Planet Name) <-> galaxy planet.name/type.name
// en mayúsculas. Los planetas de fondo no jugables se conservan en el visor
// pero se excluyen de la sim.

let dbReady = null;
async function ensureDb(onProgress = () => {}) {
  const { db, loadGameData } = await import('../gamedata.js');
  if (db.types?.size && db.constants) return db;
  try {
    dbReady ||= loadGameData(onProgress);
    await dbReady;
  } catch (e) {
    dbReady = null;
    throw new Error('no se pudo leer el juego montado (SWR_GAME): ' + (e?.message || e));
  }
  if (!db.types?.size || !db.constants) throw new Error('juego montado pero sin base de datos (GameObjectFiles/GameConstants). Revisa la carpeta montada con SWR_GAME');
  return db;
}

export async function loadOriginalGalaxy(campaignName = '', onProgress = () => {}) {
  const [{ loadCampaignData, startingGalaxy }] = await Promise.all([import('../game/galaxy.js')]);
  const db = await ensureDb(onProgress);
  let data;
  try {
    data = await loadCampaignData();
  } catch (e) {
    throw new Error('no se pudieron leer CampaignFiles/TradeRouteFiles del juego montado (SWR_GAME): ' + (e?.message || e));
  }
  const want = String(campaignName || '').toUpperCase();
  let camp = null;
  if (want) {
    camp = data.campaigns.get(want) || [...data.campaigns.values()].find(c => c.name.toUpperCase().includes(want)) || null;
  }
  camp ||= [...data.campaigns.values()].sort((a, b) => b.list('Locations').length - a.list('Locations').length)[0];
  if (!camp) throw new Error('no hay campañas en los datos del juego (monta el juego con SWR_GAME)');
  const galaxy = startingGalaxy(data, camp);
  return { data, campaign: camp, galaxy, db };
}

export function viewDataFromGalaxy(galaxy) {
  const planets = galaxy.planets.map(p => ({
    index: p.index,
    id: String(p.type?.name || p.name || `planet#${p.index}`).toUpperCase(),
    name: p.name,
    pos: [p.pos[0], p.pos[1], p.pos[2] || 0],
    radius: p.radius,
    background: !!p.background,
    selectable: p.selectable !== false && !p.background,
    owner: p.owner || null,
    type: p.type
  }));
  const routes = galaxy.routes.map(r => ({ a: r.a, b: r.b, type: r.type }));
  return { planets, routes, links: galaxy.links, lines: galaxy.data?.lines || null };
}

// Aplica el estado dinámico del sim RPG sobre la galaxia original.
// Devuelve {owners: Map(index->faction), applied, missing[], fallbacks[]}.
export function applySimToGalaxy(galaxy, sim) {
  const owners = new Map();
  const missing = [];
  const fallbacks = [];
  if (!sim) {
    for (const p of galaxy.planets) owners.set(p.index, p.owner || null);
    return { owners, applied: galaxy.planets.length, missing, fallbacks };
  }
  const byId = new Map((sim.planets || []).map(p => [String(p.id).toUpperCase(), p]));
  for (const p of galaxy.planets) {
    if (p.background) {
      owners.set(p.index, p.owner || null);
      continue;
    }
    const key = String(p.type?.name || p.name || '').toUpperCase();
    const s = byId.get(key);
    if (s) owners.set(p.index, s.owner ?? p.owner ?? null);
    else {
      // Sin dato sim: respaldo documentado = dueño de campaña, nunca inventado.
      owners.set(p.index, p.owner || null);
      missing.push(key || `#${p.index}`);
      fallbacks.push({ planet: key || `#${p.index}`, used: p.owner || null, reason: 'sin estado RPG: se conserva el dueño de campaña' });
    }
  }
  return { owners, applied: galaxy.planets.length - missing.length, missing, fallbacks };
}

function linkCost(galaxy, a, b) {
  const link = (galaxy.links[a] || []).find(l => l.to === b);
  return link ? link.cost : Infinity;
}

// BFS/Dijkstra sobre los links OFICIALES (rutas + cercanía del motor).
// Nunca usa vecinos inventados por proximidad del sim.
export function findPath(galaxy, from, to) {
  if (from === to) return { path: [from], cost: 0, legs: [] };
  const n = galaxy.planets.length;
  const dist = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const done = new Array(n).fill(false);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === to) break;
    done[u] = true;
    for (const l of galaxy.links[u] || []) {
      const nd = dist[u] + (l.cost ?? 1);
      if (nd < dist[l.to]) { dist[l.to] = nd; prev[l.to] = u; }
    }
  }
  if (!Number.isFinite(dist[to])) return { path: [], cost: Infinity, legs: [] };
  const path = [];
  for (let c = to; c >= 0; c = prev[c]) { path.unshift(c); if (c === from) break; }
  const legs = path.slice(1).map((b, i) => {
    const a = path[i];
    const route = galaxy.routes.find(r => (r.a === a && r.b === b) || (r.a === b && r.b === a)) || null;
    return { a, b, route: route ? route.type?.name || 'hyperroute' : null, official: !!route, cost: linkCost(galaxy, a, b) };
  });
  return { path, cost: dist[to], legs };
}

export const hasDirectRoute = (galaxy, a, b) =>
  galaxy.routes.some(r => (r.a === a && r.b === b) || (r.a === b && r.b === a));

export const routeBetween = (galaxy, a, b) =>
  galaxy.routes.find(r => (r.a === a && r.b === b) || (r.a === b && r.b === a)) || null;
