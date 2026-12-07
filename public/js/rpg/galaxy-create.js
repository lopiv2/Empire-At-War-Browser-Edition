// FASE 3 — Character creation overlay: piloto + facción (15) + caza.
//
// Wizard en 3 pasos sobre el catálogo centralizado (rpg/factions.js):
//  1. Piloto: nombre + profesión (rpg-core/professions.js).
//  2. Facción: tarjetas por categoría (great/regional/syndicate/insurgent)
//     con detalle ampliable. Sin emblemas inventados: inicial + color.
//  3. Caza + confirmación: alas reales del engineFaction.shipFaction
//     (listStarterWings, se adapta a mods) + resumen antes de Start.
//
// Guarda con buildRpgStart() y navega a rpg.html?galaxy=3d.
// Browser-only (DOM + game db); reglas puras en rpg-core/creation.js.
import { START_WORLD, validateCreation, buildRpgStart } from './rpg-core/creation.js';
import { PROFESSIONS } from './rpg-core/professions.js';
import { saveRpg } from './rpg-core/persist.js';
import { FACTIONS, CATEGORIES, getFaction, resolveFactionId, engineShipFactionOf } from './factions.js';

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
#galaxyCreate .gc-panel{width:860px;max-width:96vw;max-height:92vh;overflow-y:auto;background:linear-gradient(180deg,rgba(195,171,2,.07),transparent 80px),rgba(5,9,14,.95);border:1px solid rgba(255,154,42,.55);padding:16px 20px;box-sizing:border-box}
#galaxyCreate h2{margin:0 0 4px;font-size:15px;letter-spacing:2px;color:#f0d64a;text-transform:uppercase}
#galaxyCreate .gc-dim{color:#a99f78;font-size:11px;letter-spacing:1px}
#galaxyCreate .gc-steps{display:flex;gap:8px;margin:10px 0;flex-wrap:wrap}
#galaxyCreate .gc-step{padding:2px 10px;border:1px solid rgba(195,171,2,.25);color:#a99f78;font-size:11px;letter-spacing:2px;text-transform:uppercase}
#galaxyCreate .gc-step.on{border-color:#f0d64a;color:#f0d64a;background:rgba(195,171,2,.10)}
#galaxyCreate .gc-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}
#galaxyCreate .gc-sec{border:1px solid rgba(195,171,2,.25);padding:8px 10px;min-height:120px}
#galaxyCreate .gc-sec h3{margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#ff9a2a;text-transform:uppercase}
#galaxyCreate .gc-opt{display:block;width:100%;text-align:left;margin:4px 0;padding:6px 8px;background:rgba(253,248,212,.05);border:1px solid transparent;color:inherit;cursor:pointer;font:inherit}
#galaxyCreate .gc-opt small{display:block;color:#a99f78}
#galaxyCreate .gc-opt.sel{border-color:#f0d64a;background:rgba(195,171,2,.12)}
#galaxyCreate .gc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin:8px 0}
#galaxyCreate .gc-card{text-align:left;padding:8px 10px;background:rgba(253,248,212,.04);border:1px solid rgba(195,171,2,.25);border-top:3px solid var(--fc,#888);color:inherit;cursor:pointer;font:inherit;display:flex;flex-direction:column;gap:4px;min-height:118px}
#galaxyCreate .gc-card:hover{border-color:#f0d64a}
#galaxyCreate .gc-card.sel{border-color:#f0d64a;background:rgba(195,171,2,.12);box-shadow:0 0 0 1px #f0d64a inset}
#galaxyCreate .gc-card .gc-chead{display:flex;align-items:center;gap:8px}
#galaxyCreate .gc-emblem{width:30px;height:30px;flex:0 0 30px;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;border:1px solid var(--fc,#888);color:var(--fc,#fff);background:rgba(0,0,0,.45)}
#galaxyCreate .gc-card b{font-size:13px;letter-spacing:.5px}
#galaxyCreate .gc-cat{font-size:10px;letter-spacing:2px;text-transform:uppercase;padding:1px 6px;border:1px solid currentColor;opacity:.9}
#galaxyCreate .gc-cat.cat-great{color:#f0d64a}
#galaxyCreate .gc-cat.cat-regional{color:#7dd7ff}
#galaxyCreate .gc-cat.cat-syndicate{color:#ff8a5c}
#galaxyCreate .gc-cat.cat-insurgent{color:#ff5c5c}
#galaxyCreate .gc-card p{margin:0;font-size:11px;line-height:1.45;color:#fdf8d4;opacity:.92}
#galaxyCreate .gc-card small{color:#a99f78;font-size:10px}
#galaxyCreate .gc-detail{border:1px solid rgba(240,210,74,.5);padding:10px 12px;margin:8px 0;background:rgba(195,171,2,.06)}
#galaxyCreate .gc-detail h4{margin:0 0 4px;font-size:13px;letter-spacing:1px;color:#f0d64a;text-transform:uppercase}
#galaxyCreate .gc-kv{display:grid;grid-template-columns:130px 1fr;gap:2px 8px;font-size:11px;margin:6px 0}
#galaxyCreate .gc-kv dt{color:#a99f78}
#galaxyCreate .gc-kv dd{margin:0}
#galaxyCreate .gc-row{display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap}
#galaxyCreate input[type=text]{background:#020608;border:1px solid rgba(195,171,2,.4);color:#fdf8d4;padding:6px 10px;font:inherit;width:200px;max-width:60vw}
#galaxyCreate .gc-btn{padding:6px 16px;border:1px solid rgba(195,171,2,.4);background:linear-gradient(180deg,rgba(60,54,20,.85),rgba(20,18,8,.9));color:#fdf8d4;cursor:pointer;font:inherit;letter-spacing:1px;text-transform:uppercase}
#galaxyCreate .gc-btn:hover:not(:disabled){border-color:#f0d64a}
#galaxyCreate .gc-btn:disabled{opacity:.4;cursor:default}
#galaxyCreate .gc-err{color:#ff8a8a;margin-top:8px;white-space:pre-wrap}
#galaxyCreate .gc-summary{border:1px solid rgba(195,171,2,.25);padding:8px 10px;font-size:12px}
@media (max-width:700px){#galaxyCreate .gc-cols{grid-template-columns:1fr}#galaxyCreate .gc-kv{grid-template-columns:1fr}}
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
    `<h2>Galaxy mode — new pilot</h2><div class="gc-dim">1 Piloto · 2 Facción (15) · 3 Caza y confirmación. Empieza en el mapa galáctico.</div>` +
    `<div class="gc-steps"><span class="gc-step" data-step="1">1 · Piloto</span><span class="gc-step" data-step="2">2 · Facción</span><span class="gc-step" data-step="3">3 · Confirmar</span></div>` +
    `<div data-pane="1"><div class="gc-cols"><div class="gc-sec" data-sec="pilot"><h3>Pilot</h3><label>Pilot <input type="text" data-name value="Pilot" maxlength="24"></label><div class="gc-dim" style="margin-top:6px">Mundo inicial: seed ${START_WORLD.seed} · ${START_WORLD.biome} (el viaje viene después).</div></div>` +
    `<div class="gc-sec" data-sec="profession"><h3>Profession</h3></div></div></div>` +
    `<div data-pane="2" hidden><div class="gc-sec"><h3>Facción — elige una de 15</h3><div class="gc-dim">Grandes potencias · regionales · sindicatos (redes, sin planetas) · insurgentes (bases/influencia). Pulsa una tarjeta para ver el detalle.</div><div class="gc-grid" data-sec="faction"></div><div class="gc-detail" data-detail hidden></div></div></div>` +
    `<div data-pane="3" hidden><div class="gc-cols"><div class="gc-sec" data-sec="ship"><h3>Fighter</h3><div class="gc-dim">elige facción primero</div></div>` +
    `<div class="gc-sec"><h3>Confirmación</h3><div class="gc-summary" data-summary>—</div></div></div></div>` +
    `<div class="gc-row"><button class="gc-btn" data-act="cancel">Back</button><span style="flex:1"></span>` +
    `<button class="gc-btn" data-act="prev">Atrás</button><button class="gc-btn" data-act="next">Siguiente</button>` +
    `<button class="gc-btn" data-act="start" disabled>Start RPG</button></div>` +
    `<div class="gc-err" hidden></div>`;
  root.appendChild(panel);
  document.body.appendChild(root);

  const sel = { name: 'Pilot', faction: null, profession: null, ship: null };
  let step = 1;
  const err = msg => {
    const e = panel.querySelector('.gc-err');
    e.hidden = !msg;
    e.textContent = msg || '';
  };
  const panes = () => panel.querySelectorAll('[data-pane]');
  const steps = () => panel.querySelectorAll('.gc-step');
  const showStep = n => {
    step = Math.min(3, Math.max(1, n));
    panes().forEach(p => { p.hidden = String(p.dataset.pane) !== String(step); });
    steps().forEach(s => s.classList.toggle('on', Number(s.dataset.step) === step));
    panel.querySelector('[data-act="prev"]').disabled = step === 1;
    panel.querySelector('[data-act="next"]').disabled = step === 3;
    refresh();
  };
  const refresh = () => {
    panel.querySelector('[data-act="start"]').disabled = !validateCreation({
      name: sel.name, faction: sel.faction, profession: sel.profession, ship: sel.ship
    }).ok;
    const sum = panel.querySelector('[data-summary]');
    if (sum) {
      const f = getFaction(sel.faction);
      sum.innerHTML = f
        ? `<b>${sel.name || 'Pilot'}</b> · ${f.name} <span class="gc-dim">(${CATEGORIES[f.category]?.label || f.category})</span><br>` +
          `<span class="gc-dim">Profesión:</span> ${sel.profession || '—'} · <span class="gc-dim">Caza:</span> ${sel.ship || '—'}<br>` +
          `<span class="gc-dim">Bando táctico:</span> ${f.engineRef.faction} · <span class="gc-dim">Naves:</span> ${f.engineRef.shipFaction} · <span class="gc-dim">Territorio:</span> ${f.capabilities.territoryMode}`
        : 'Elige piloto, facción y caza para activar Start.';
    }
  };
  const pick = (sec, id, btn) => {
    sel[sec] = id;
    panel.querySelectorAll(`[data-sec="${sec}"] .gc-opt, [data-sec="${sec}"] .gc-card`).forEach(b => b.classList.toggle('sel', b === btn));
    err('');
    refresh();
  };

  panel.querySelector('[data-act="cancel"]').addEventListener('click', () => {
    root.remove();
    cancel();
  });
  panel.querySelector('[data-act="prev"]').addEventListener('click', () => showStep(step - 1));
  panel.querySelector('[data-act="next"]').addEventListener('click', () => showStep(step + 1));
  panel.querySelector('[data-name]').addEventListener('input', e => { sel.name = e.target.value; refresh(); });

  // Paso 1: profesiones.
  const profBox = panel.querySelector('[data-sec="profession"]');
  for (const p of PROFESSIONS) {
    const b = document.createElement('button');
    b.className = 'gc-opt';
    b.innerHTML = `${p.name}<small>${p.desc}</small>`;
    b.addEventListener('click', () => pick('profession', p.id, b));
    profBox.appendChild(b);
  }

  // Paso 2: tarjetas de facción (catálogo central, siempre disponible).
  const facGrid = panel.querySelector('[data-sec="faction"]');
  const detail = panel.querySelector('[data-detail]');
  const renderDetail = id => {
    const f = getFaction(id);
    if (!f) { detail.hidden = true; detail.innerHTML = ''; return; }
    const cat = CATEGORIES[f.category];
    detail.hidden = false;
    detail.innerHTML =
      `<h4><span style="color:${f.color}">■</span> ${f.name} <span class="gc-dim">· ${f.shortName} · ${cat?.label || f.category}</span></h4>` +
      `<div>${f.description}</div>` +
      `<dl class="gc-kv">` +
      `<dt>Continuidad</dt><dd>${f.continuity} <span class="gc-dim">· ${f.loreNote || ''}</span></dd>` +
      `<dt>Situación</dt><dd>${f.eraStatus} <span class="gc-dim">· ${f.eraNote || ''}</span></dd>` +
      `<dt>Política</dt><dd>${f.politics}</dd>` +
      `<dt>Militar</dt><dd>${f.military}</dd>` +
      `<dt>Economía</dt><dd>${f.economy}</dd>` +
      `<dt>Diplomacia</dt><dd>${f.diplomacy}</dd>` +
      `<dt>IA</dt><dd>${f.aiProfile}</dd>` +
      `<dt>Territorio</dt><dd>${f.capabilities.territoryMode} <span class="gc-dim">· planetas:${f.capabilities.canOwnPlanets ? 'sí' : 'no'} bases:${f.capabilities.canOwnBases ? 'sí' : 'no'} flotas:${f.capabilities.canHaveFleets ? 'sí' : 'no'}</span></dd>` +
      `<dt>Motor</dt><dd>bando ${f.engineRef.faction} · naves ${f.engineRef.shipFaction} <span class="gc-dim">· ${f.engineRef.reason}</span></dd>` +
      `</dl>` +
      `<div class="gc-dim">${f.territories.note || ''}${f.territories.zones?.length ? ' · ' + f.territories.zones.join(' · ') : ''}</div>`;
  };
  for (const f of FACTIONS) {
    const b = document.createElement('button');
    b.className = 'gc-card';
    b.style.setProperty('--fc', f.color);
    b.title = `${f.name} — ${f.description}`;
    b.innerHTML =
      `<span class="gc-chead"><span class="gc-emblem" aria-hidden="true">${f.shortName.slice(0, 1)}</span><b>${f.name}</b></span>` +
      `<span class="gc-cat cat-${f.category}">${CATEGORIES[f.category]?.label || f.category}</span>` +
      `<p>${f.description}</p>` +
      `<small>${f.politics} · ${f.capabilities.territoryMode}</small>`;
    b.addEventListener('click', async () => {
      pick('faction', f.id, b);
      renderDetail(f.id);
      await loadShips(f.id);
    });
    facGrid.appendChild(b);
  }

  // Paso 3: cazas del bando real (fallback documentado).
  const shipBox = panel.querySelector('[data-sec="ship"]');
  async function loadShips(factionId) {
    sel.ship = null;
    const canonical = resolveFactionId(factionId) || factionId;
    const wingFaction = engineShipFactionOf(canonical);
    const surplus = wingFaction !== canonical;
    shipBox.innerHTML = `<h3>Fighter</h3><div class="gc-dim">reading wings…${surplus ? ` (${wingFaction} fallback)` : ''}</div>`;
    refresh();
    const wings = await listStarterWings(wingFaction);
    shipBox.innerHTML = '<h3>Fighter</h3>';
    if (!wings.length) {
      shipBox.innerHTML += `<div class="gc-dim">No wings found for ${canonical} (fallback ${wingFaction}) in this data.</div>`;
      return;
    }
    for (const w of wings) {
      const ob = document.createElement('button');
      ob.className = 'gc-opt';
      ob.innerHTML = `${w.label}<small>${w.type}${Number.isFinite(w.cost) ? ` · ${w.cost}c` : ''}${surplus ? ' · fallback' : ''}</small>`;
      ob.addEventListener('click', () => pick('ship', w.type, ob));
      shipBox.appendChild(ob);
    }
    refresh();
  }

  panel.querySelector('[data-act="start"]').addEventListener('click', () => {
    const args = { name: sel.name, faction: sel.faction, profession: sel.profession, ship: sel.ship };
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
    // El modo RPG empieza en el mapa galáctico con galaxia FRESCA de 15:
    // cada piloto nuevo genera su semilla (si reutilizara seed 1/slot auto,
    // heredaría la galaxia vieja de 3). La facción viaja en la URL como
    // respaldo por si el save fallara al leer en destino; sin ?resume:
    // ese parámetro es solo retorno de batalla, nunca inicio.
    const freshSeed = 1 + Math.floor(Math.random() * 999998);
    location.href = `rpg.html?galaxy=3d&faction=${encodeURIComponent(state.flags.faction)}&galaxy-seed=${freshSeed}`;
  });

  showStep(1);
}
