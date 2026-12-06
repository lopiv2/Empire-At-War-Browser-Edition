// HITO 8 slice 3 (Galaxy mode) - character creation overlay for the main menu.
//
// Opened from the single-player Galaxy button (frontend.js extraModes, like
// Instant Battle/Sandbox). Factions are the real game factions, fighters are
// the real buildable squadron wings queried from the game db (adapts to mods);
// professions come from rpg-core/professions.js. On Start it writes the
// explore save and navigates to the galaxy map (rpg.html?galaxy=3d, HITO 10:
// the map is where the RPG starts; landing on a surface happens from there).
// Browser-only (DOM + game db); the pure rules live in rpg-core/creation.js.
import { CREATION_FACTIONS, START_WORLD, validateCreation, buildRpgStart } from './rpg-core/creation.js';
import { PROFESSIONS } from './rpg-core/professions.js';
import { saveRpg } from './rpg-core/persist.js';

/** Real fighter wings of a faction, cheapest first (max 3). Empty when no data. */
export async function listStarterWings(faction) {
  try {
    const [{ db, skirmishStation }, { buildListFor, isUpgradeType, buildCost }] = await Promise.all([
      import('../gamedata.js'),
      import('../game/sim.js')
    ]);
    const seen = new Set();
    const wings = [];
    for (let st = skirmishStation(faction), guard = 0; st && guard < 8; st = db.type(st.str('Next_Level_Base')), guard++) {
      for (const t of buildListFor(st, faction)) {
        if (isUpgradeType(t) || seen.has(t) || !t.has('Squadron_Units')) continue;
        seen.add(t);
        wings.push(t);
      }
    }
    const cost = t => {
      try {
        return buildCost(t);
      } catch {
        return Infinity;
      }
    };
    return wings
      .sort((a, b) => cost(a) - cost(b) || (a.name < b.name ? -1 : 1))
      .slice(0, 3)
      .map(t => ({ type: t.name, label: wingLabel(db, t), cost: cost(t) }));
  } catch {
    return [];
  }
}

function wingLabel(db, t) {
  try {
    return db.t(t.str('Text_ID')) || t.name.replace(/_/g, ' ');
  } catch {
    return t.name.replace(/_/g, ' ');
  }
}

const css = `
#galaxyCreate{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;background:rgba(2,6,10,.88);font:13px/1.6 monospace;color:#fdf8d4}
#galaxyCreate .gc-panel{width:720px;max-width:94vw;max-height:90vh;overflow-y:auto;background:linear-gradient(180deg,rgba(195,171,2,.07),transparent 80px),rgba(5,9,14,.95);border:1px solid rgba(255,154,42,.55);padding:16px 20px}
#galaxyCreate h2{margin:0 0 4px;font-size:15px;letter-spacing:2px;color:#f0d64a;text-transform:uppercase}
#galaxyCreate .gc-dim{color:#a99f78;font-size:11px;letter-spacing:1px}
#galaxyCreate .gc-cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:12px 0}
#galaxyCreate .gc-sec{border:1px solid rgba(195,171,2,.25);padding:8px 10px;min-height:150px}
#galaxyCreate .gc-sec h3{margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#ff9a2a;text-transform:uppercase}
#galaxyCreate .gc-opt{display:block;width:100%;text-align:left;margin:4px 0;padding:6px 8px;background:rgba(253,248,212,.05);border:1px solid transparent;color:inherit;cursor:pointer;font:inherit}
#galaxyCreate .gc-opt small{display:block;color:#a99f78}
#galaxyCreate .gc-opt.sel{border-color:#f0d64a;background:rgba(195,171,2,.12)}
#galaxyCreate .gc-row{display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap}
#galaxyCreate input[type=text]{background:#020608;border:1px solid rgba(195,171,2,.4);color:#fdf8d4;padding:6px 10px;font:inherit;width:200px}
#galaxyCreate .gc-btn{padding:6px 16px;border:1px solid rgba(195,171,2,.4);background:linear-gradient(180deg,rgba(60,54,20,.85),rgba(20,18,8,.9));color:#fdf8d4;cursor:pointer;font:inherit;letter-spacing:1px;text-transform:uppercase}
#galaxyCreate .gc-btn:hover:not(:disabled){border-color:#f0d64a}
#galaxyCreate .gc-btn:disabled{opacity:.4;cursor:default}
#galaxyCreate .gc-err{color:#ff8a8a;margin-top:8px;white-space:pre-wrap}
`;

/** Open the creation screen. cancel() restores the menu (like instant/sandbox). */
export async function openGalaxyCreate(cancel) {
  const root = document.createElement('div');
  root.id = 'galaxyCreate';
  const style = document.createElement('style');
  style.textContent = css;
  root.appendChild(style);
  const panel = document.createElement('div');
  panel.className = 'gc-panel';
  panel.innerHTML =
    `<h2>Galaxy mode — new pilot</h2><div class="gc-dim">Faction, profession and starter fighter. Then the RPG starts on the galaxy map.</div>` +
    `<div class="gc-cols"><div class="gc-sec" data-sec="faction"><h3>Faction</h3><div class="gc-dim">reading game data…</div></div>` +
    `<div class="gc-sec" data-sec="profession"><h3>Profession</h3></div>` +
    `<div class="gc-sec" data-sec="ship"><h3>Fighter</h3><div class="gc-dim">pick a faction first</div></div></div>` +
    `<div class="gc-row"><label>Pilot <input type="text" data-name value="Pilot" maxlength="24"></label>` +
    `<span style="flex:1"></span><button class="gc-btn" data-act="cancel">Back</button>` +
    `<button class="gc-btn" data-act="start" disabled>Start RPG</button></div>` +
    `<div class="gc-err" hidden></div>`;
  root.appendChild(panel);
  document.body.appendChild(root);

  const sel = { faction: null, profession: null, ship: null };
  const err = msg => {
    const e = panel.querySelector('.gc-err');
    e.hidden = !msg;
    e.textContent = msg || '';
  };
  const refresh = () => {
    panel.querySelector('[data-act="start"]').disabled = !validateCreation({
      name: panel.querySelector('[data-name]').value,
      faction: sel.faction,
      profession: sel.profession,
      ship: sel.ship
    }).ok;
  };
  const pick = (sec, id, btn) => {
    sel[sec] = id;
    panel.querySelectorAll(`[data-sec="${sec}"] .gc-opt`).forEach(b => b.classList.toggle('sel', b === btn));
    err('');
    refresh();
  };

  panel.querySelector('[data-act="cancel"]').addEventListener('click', () => {
    root.remove();
    cancel();
  });
  panel.querySelector('[data-name]').addEventListener('input', refresh);

  // Professions (pure data, always available).
  const profBox = panel.querySelector('[data-sec="profession"]');
  for (const p of PROFESSIONS) {
    const b = document.createElement('button');
    b.className = 'gc-opt';
    b.innerHTML = `${p.name}<small>${p.desc}</small>`;
    b.addEventListener('click', () => pick('profession', p.id, b));
    profBox.appendChild(b);
  }

  // Factions (real game factions only) + independent colonists, always available.
  // Colonists fly Rebel surplus wings: they own no military wings in the data.
  const facBox = panel.querySelector('[data-sec="faction"]');
  facBox.querySelector('.gc-dim')?.remove();
  let factions = [];
  try {
    const { db } = await import('../gamedata.js');
    factions = CREATION_FACTIONS.filter(f => {
      if (f === 'Settlers') return true;
      try {
        return !!db.faction(f);
      } catch {
        return false;
      }
    });
  } catch {
    factions = ['Settlers'];
  }
  if (!factions.length) {
    facBox.innerHTML += `<div class="gc-dim">No game data mounted — mount the game (SWR_GAME) to pick a faction.</div>`;
    return;
  }
  const shipBox = panel.querySelector('[data-sec="ship"]');
  for (const f of factions) {
    const b = document.createElement('button');
    b.className = 'gc-opt';
    b.innerHTML = `${f}`;
    b.addEventListener('click', async () => {
      pick('faction', f, b);
      sel.ship = null;
      const surplus = f === 'Settlers';
      const wingFaction = surplus ? 'Rebel' : f;
      shipBox.innerHTML = `<h3>Fighter</h3><div class="gc-dim">reading wings…${surplus ? ' (Rebel surplus)' : ''}</div>`;
      refresh();
      const wings = await listStarterWings(wingFaction);
      shipBox.innerHTML = '<h3>Fighter</h3>';
      if (!wings.length) {
        shipBox.innerHTML += `<div class="gc-dim">No wings found for ${f} in this data.</div>`;
        return;
      }
      for (const w of wings) {
        const ob = document.createElement('button');
        ob.className = 'gc-opt';
        ob.innerHTML = `${w.label}<small>${w.type}${Number.isFinite(w.cost) ? ` · ${w.cost}c` : ''}${surplus ? ' · surplus' : ''}</small>`;
        ob.addEventListener('click', () => pick('ship', w.type, ob));
        shipBox.appendChild(ob);
      }
      refresh();
    });
    facBox.appendChild(b);
  }

  panel.querySelector('[data-act="start"]').addEventListener('click', () => {
    const args = {
      name: panel.querySelector('[data-name]').value,
      faction: sel.faction,
      profession: sel.profession,
      ship: sel.ship
    };
    const bad = validateCreation(args);
    if (!bad.ok) {
      err(bad.reason);
      return;
    }
    let state;
    try {
      state = buildRpgStart(args);
    } catch (e) {
      err(e.message);
      return;
    }
    const r = saveRpg('explore', state);
    if (!r.ok) {
      err(`could not write the RPG save: ${r.reason}`);
      return;
    }
    // HITO 10: el modo RPG empieza en el mapa galáctico, con todo lo
    // implementado (viaje, duelos, aterrizaje). La facción viaja en la URL
    // como respaldo por si el save fallara al leer en destino; sin ?resume:
    // ese parámetro es solo retorno de batalla, nunca inicio.
    location.href = `rpg.html?galaxy=3d&faction=${encodeURIComponent(args.faction)}`;
  });
}
