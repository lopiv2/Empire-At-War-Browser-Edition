// HITO 1 — bus de eventos RPG sobre el núcleo, sin modificarlo.
// Fuentes reales: onOrbit (galaxy.js), onProductionEvent(kind, planetIdx, type)
// (galacticproduction.js) y los hooks de crédito de galaxy (ranura única: se
// encadenan, nunca se sustituyen). Si el dueño reasigna su hook después de
// attachProbes, ese evento se pierde: documentado, no silencioso (ver recent()).
// Sin imports estáticos a game/*: todo es import() perezoso. Seguro en Node.
export const EVENTS = ['orbit', 'production', 'credit', 'warn'];

const handlers = new Map();
const LOG = [];
const LOG_MAX = 200;

export function on(evt, fn) {
  if (!EVENTS.includes(evt)) throw new Error(`unknown rpg event: ${evt}`);
  let set = handlers.get(evt);
  if (!set) handlers.set(evt, (set = new Set()));
  set.add(fn);
  return () => off(evt, fn);
}

export function off(evt, fn) {
  handlers.get(evt)?.delete(fn);
}

function emit(evt, data) {
  LOG.push({ at: Date.now(), evt, ...data });
  if (LOG.length > LOG_MAX) LOG.splice(0, LOG.length - LOG_MAX);
  for (const fn of [...(handlers.get(evt) || [])])
    try {
      fn(data);
    } catch (e) {
      LOG.push({ at: Date.now(), evt: 'warn', where: 'handler:' + evt, reason: e.message });
    }
}

/** Últimos n eventos (útil para rpg.html?probe y tests). */
export const recent = (n = 50) => LOG.slice(-Math.max(1, n));
export const clearLog = () => LOG.splice(0);

const CREDIT_HOOKS = ['storyCreditChange', 'budgetCreditChange', 'victoryCreditChange'];

/**
 * Conecta sondas de solo-observación al juego vivo. Devuelve detach().
 * No llama a ninguna acción del juego: solo escucha.
 */
export function attachProbes(game) {
  let alive = true;
  const cleanups = [];
  const later = p =>
    p.then(off => {
      if (!alive) {
        try {
          off?.();
        } catch {}
        return;
      }
      if (off) cleanups.push(off);
    });
  const g = game?.galaxy;
  if (!g) {
    emit('warn', { where: 'attachProbes', reason: 'no galactic game' });
    return () => {};
  }
  later(
    import('../game/galaxy.js').then(
      m =>
        m.onOrbit((planet, owner, units, raid) =>
          emit('orbit', {
            planet: planet?.name || planet?.type?.name || null,
            owner: owner ?? null,
            units: Array.isArray(units) ? units.length : 0,
            raid: !!raid
          })
        ),
      e => emit('warn', { where: 'onOrbit', reason: e.message })
    )
  );
  later(
    import('../game/galacticproduction.js').then(
      m => m.onProductionEvent((kind, planet, type) => emit('production', { kind, planet, type: type?.name || String(type) })),
      e => emit('warn', { where: 'onProductionEvent', reason: e.message })
    )
  );
  for (const hook of CREDIT_HOOKS) {
    const prev = g[hook];
    const wrapped = (...args) => {
      try {
        return prev?.(...args);
      } finally {
        emit('credit', { hook, owner: args[0] ?? null, value: args[1] ?? null });
      }
    };
    try {
      g[hook] = wrapped;
      cleanups.push(() => {
        if (g[hook] === wrapped) g[hook] = prev;
      });
    } catch (e) {
      emit('warn', { where: hook, reason: e.message });
    }
  }
  return () => {
    alive = false;
    for (const c of cleanups.splice(0))
      try {
        c();
      } catch {}
  };
}
