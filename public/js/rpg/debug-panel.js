// SWR Debug panel — floating dev UI. Lazy, isolated, zero impact when disabled.
// Enabled with ?debug[=1] or ?05 (compatibility alias) on localhost/dev.
// Imported as a plain module script AFTER main.js; never imported BY the core.
import { SWRDebug, isDebugEnabled } from './debug-api.js';

if (typeof document !== 'undefined' && isDebugEnabled()) mount();

function mount() {
  if (document.getElementById('swr-debug')) return;
  const css = document.createElement('style');
  css.textContent = `#swr-debug{position:fixed;left:10px;top:10px;z-index:99999;width:380px;max-height:70vh;display:flex;flex-direction:column;background:rgba(4,8,12,.94);border:1px solid #4fd2ff55;border-radius:10px;color:#d7f3ff;font:12px/1.5 monospace;box-shadow:0 8px 30px #000a}#swr-debug header{display:flex;gap:8px;align-items:center;padding:8px 10px;cursor:pointer;user-select:none}#swr-debug header b{color:#4fd2ff}#swr-debug .body{overflow:auto;padding:0 10px 10px}#swr-debug .row{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}#swr-debug button{background:#0b2230;border:1px solid #4fd2ff55;color:#d7f3ff;border-radius:6px;padding:3px 8px;cursor:pointer;font:inherit}#swr-debug button:hover{background:#134052}#swr-debug input{background:#06121a;border:1px solid #4fd2ff33;color:#d7f3ff;border-radius:6px;padding:3px 6px;font:inherit;width:90px}#swr-debug pre{background:#020608;border-radius:6px;padding:8px;max-height:30vh;overflow:auto;white-space:pre-wrap}#swr-debug img{max-width:100%;border-radius:6px}#swr-debug .hint{opacity:.65}#swr-debug a{color:#4fd2ff;text-decoration:none;border:1px solid #4fd2ff44;border-radius:6px;padding:3px 8px}#swr-debug a:hover{background:#134052}`;
  document.head.appendChild(css);

  const el = document.createElement('div');
  el.id = 'swr-debug';
  el.innerHTML = `<header><b>◆ SWR Debug</b><span class="hint">F9 · ?debug · ?05</span><span style="flex:1"></span><button data-a="hide">–</button></header>
  <div class="body">
    <div class="row" data-g="links"><span class="hint">ir a:</span><a href="viewer.html?model=EV_STARDESTROYER.ALO&debug" title="Visor de modelos">A visor</a><a href="play.html?autostart&faction=Empire&enemy=Rebel&map=KUAT&debug" title="Batalla espacial">B espacio</a><a href="play.html?mode=land&debug" title="Batalla terrestre">C tierra</a><a href="play.html?benchmark=100&debug" title="Benchmark 100 vs 100">D bench</a><a href="play.html?debug" title="Elige Conquest en el menú">E conquest</a><a href="rpg.html?planet=7&biome=arid" title="Walk arid seed 7">F arid</a><a href="rpg.html?planet=7&biome=snow" title="Walk snow seed 7">G snow</a><a href="rpg.html?planet=7&biome=arid&n=512" title="Stream arid seed 7">H arid+</a><a href="rpg.html?planet=7&biome=snow&n=512" title="Stream snow seed 7">I snow+</a><a href="rpg.html?galaxy=1" title="Persistent galaxy sim">J galaxy</a><a href="rpg.html?galaxy=3d" title="Galaxy Mode: mapa galáctico original 3D">K map3D</a></div>
    <div class="row" data-g="read">
      <button data-f="inspectGameState">game</button><button data-f="inspectScene">scene</button><button data-f="inspectPlanet">planet</button><button data-f="inspectTerrain">terrain</button><button data-f="inspectShip">ship</button><button data-f="inspectFaction">faction</button><button data-f="inspectEconomy">economy</button><button data-f="inspectPerformance">perf</button><button data-f="captureScreenshot">shot</button>
    </div>
    <div class="row"><input id="swr-t" placeholder="tipo TIE_Fighter…" style="width:150px"><input id="swr-n" placeholder="n=1"><button data-f="spawnShip">spawn</button><button data-f="generateMission">mission</button></div>
    <div class="row"><input id="swr-x" placeholder="x"><input id="swr-y" placeholder="y"><button data-f="teleportPlayer">teleport</button><input id="swr-p" placeholder="planeta idx" style="width:80px"><input id="swr-f" placeholder="facción" style="width:100px"><button data-f="setPlanetOwner">owner</button><input id="swr-s" placeholder="s=45" style="width:60px"><button data-f="advanceSimulation">+time</button></div>
    <pre id="swr-out">SWRDebug listo. Abre una batalla o campaña y pulsa game/scene. Consola: window.SWRDebug</pre>
  </div>`;
  document.body.appendChild(el);

  const out = el.querySelector('#swr-out');
  const show = v => {
    if (v && v.dataUrl) {
      out.innerHTML = '';
      const img = document.createElement('img');
      img.src = v.dataUrl;
      out.appendChild(img);
      return;
    }
    out.textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 1).slice(0, 8000);
  };
  el.querySelector('header').addEventListener('click', e => {
    if (e.target.dataset.a === 'hide')
      el.querySelector('.body').style.display = el.querySelector('.body').style.display === 'none' ? '' : 'none';
  });
  el.querySelectorAll('button[data-f]').forEach(b =>
    b.addEventListener('click', async () => {
      const f = b.dataset.f;
      b.disabled = true;
      try {
        const $ = id => document.getElementById(id).value;
        let r;
        if (f === 'spawnShip') r = await SWRDebug.spawnShip($('swr-t'), +$('swr-n') || 1);
        else if (f === 'teleportPlayer') r = await SWRDebug.teleportPlayer(+$('swr-x'), +$('swr-y'));
        else if (f === 'setPlanetOwner')
          r = await SWRDebug.setPlanetOwner($('swr-p') === '' ? undefined : +$('swr-p'), $('swr-f') || undefined);
        else if (f === 'advanceSimulation') r = await SWRDebug.advanceSimulation(+$('swr-s') || 45);
        else if (f === 'inspectPlanet' || f === 'inspectShip') {
          const t = $('swr-t');
          r = await SWRDebug[f](t === '' ? undefined : isNaN(+t) ? t : +t);
        } else r = await SWRDebug[f]();
        show(r);
      } catch (e) {
        show({ ok: false, reason: e.message });
      } finally {
        b.disabled = false;
      }
    })
  );
  addEventListener('keydown', e => {
    if (e.key === 'F9') el.style.display = el.style.display === 'none' ? '' : 'none';
  });
}
