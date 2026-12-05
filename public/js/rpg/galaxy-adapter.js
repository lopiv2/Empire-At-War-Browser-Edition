// HITO 1 — vistas de solo lectura sobre Galactic Conquest.
// No escribe en galaxy: para mutar, HITO 6+ (aquí solo describir + snapshot).
// Sin imports estáticos a game/* (import() perezoso). Seguro en Node.
const live = () => globalThis.game || null;

export const isGalacticGame = (game = live()) => !!game?.galaxy;

/** Resumen seguro (nombres/números, sin referencias vivas). */
export function describeGalaxy(game = live()) {
  if (!game?.galaxy) return { ok: false, reason: 'no galactic game (open a campaign)' };
  const g = game.galaxy;
  return {
    ok: true,
    mode: 'galactic',
    time: g.time || 0,
    fiscal: g.fiscal || null,
    planets: g.planets.length,
    fleets: g.fleets.length,
    routes: g.routes.length,
    players: g.players.map(p => ({ faction: p.faction, credits: Math.round(p.credits), tech: p.tech ?? null })),
    me: game.localFaction ?? game.me ?? null,
    selected: game.selected ?? -1
  };
}

export function listPlanets(game = live(), owner) {
  if (!game?.galaxy) return { ok: false, reason: 'no galactic game' };
  const all = game.galaxy.planets.map((p, i) => ({
    index: i,
    name: p.name || p.type?.name || `planet#${i}`,
    owner: p.owner ?? null,
    station: p.station?.name || null,
    ground: (p.groundStructures || []).length,
    orbital: (p.orbitalStructures || []).length
  }));
  return { ok: true, planets: owner ? all.filter(p => p.owner === owner) : all };
}

export function getPlanet(game = live(), sel) {
  const r = listPlanets(game);
  if (!r.ok) return r;
  const p =
    typeof sel === 'number'
      ? r.planets[sel]
      : typeof sel === 'string'
        ? r.planets.find(x => x.name === sel)
        : r.planets[game.selected] || null;
  if (!p) return { ok: false, reason: 'planet not found', count: r.planets.length };
  const full = game.galaxy.planets[p.index];
  return {
    ok: true,
    ...p,
    politicalOwner: full.politicalOwner ?? null,
    garrison: (full.garrison || []).length,
    routes: game.galaxy.routes.filter(x => x.a === p.index || x.b === p.index).length
  };
}

/** Snapshot real vía snapshotGalaxy (lectura). Devuelve forma + tamaño, no el dump. */
export async function describeSnapshot(game = live()) {
  if (!game?.galaxy) return { ok: false, reason: 'no galactic game' };
  const m = await import('../game/galaxy.js');
  const s = m.snapshotGalaxy(game.galaxy);
  const json = JSON.stringify(s);
  return {
    ok: true,
    keys: Object.keys(s),
    planets: s.planets?.length ?? null,
    bytes: json.length
  };
}

// applyGalaxy (escritura) queda fuera del HITO 1 a propósito: ver HITO 6 persistencia.
