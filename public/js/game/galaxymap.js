// GalaxyMapView — visor galáctico original extraído de GalacticGame.
//
// Reutiliza (sin copiar): escena Three.js, modelos/texturas/coordenadas/rutas
// originales, cámara, Raycaster de selección, RouteBatches y orden de pintado.
// No inicializa economía, IA, turnos RTS, conquista, HUD de campaña, historia,
// red ni multijugador. Recibe datos por parámetros y avisa por callbacks.
//
// Uso RPG:
//   const view = new GalaxyMapView({ container, planets, routes, lines });
//   await view.init();
//   view.onSelect = i => ...;   // solo informa + fija destino, nunca conquista
//   view.setOwners(new Map([[planetIndex, factionName]]));
import * as THREE from 'three';

import { db } from '../gamedata.js';
import { loadModel, lighting, planetLighting, planetClock, setPlanetTextureCap } from '../model.js';
import { loadTexture } from '../dds.js';
import { RouteBatches } from './routebatch.js';
import { placeGalacticModel, renderGalacticScenes } from './galacticscenes.js';
import { routeStyle, routeSettings, routeAxes } from './galacticroutes.js';
import { GalacticModelFade } from './galacticfade.js';
import { PLANET_RADIUS } from './galaxy.js';
import { releaseRenderer } from '../rendererrelease.js';
import { pixelRatio } from '../gfx.js';

const DEG = Math.PI / 180;
const PLANET_TEXTURE_CAP = 1024;

const rgb = s => {
  const v = String(s || '')
    .split(/[\s,]+/)
    .map(parseFloat)
    .filter(Number.isFinite);
  return v.length >= 3 ? [v[0] / 255, v[1] / 255, v[2] / 255] : [0.5, 0.5, 0.5];
};
const smooth = t => t * t * (3 - 2 * t);
const same = (a, b) => !!a && !!b && String(a).toUpperCase() === String(b).toUpperCase();

function camDefaults() {
  let C = null;
  try {
    C = db?.constants;
  } catch {
    C = null;
  }
  const num = (k, d) => {
    try {
      return C ? C.num(k, d) : d;
    } catch {
      return d;
    }
  };
  const vec = (k, d) => {
    try {
      const v = C ? C.vec(k, d) : d;
      return [v[0] ?? d[0], v[1] ?? d[1], v[2] ?? d[2]];
    } catch {
      return d;
    }
  };
  return {
    pitch: num('GMC_InitialPitchAngleDegrees', -30),
    zoomPitch: num('GMC_ZoomedPitchAngleDegrees', -35),
    pull: num('GMC_InitialPullbackDistance', 700),
    zoomPull: num('GMC_ZoomedPullbackPlanetRadiusFraction', 3),
    zoomOffset: vec('GMC_ZoomedPositionOffsetPlanetRadiusFractions', [0, 0, 1.05]),
    zoomTime: num('GMC_ZoomTime', 0.65),
    plane: num('Galactic_Scroll_Plane', 10),
    dragFactor: num('Galactic_Right_Button_Scroll_Speed_Factor', 0.25)
  };
}

export class GalaxyMapView {
  constructor({ container, planets = [], routes = [], lines = null, getOwner = null, isVisible = null, onSelect = null, onZoom = null, colorProvider = null } = {}) {
    this.container = container || document.body;
    this.planets = planets;
    this.routes = routes;
    this.lines = lines;
    this.getOwner = getOwner || (p => p.owner || null);
    this.isVisible = isVisible || (() => true);
    this.onSelect = onSelect || (() => {});
    this.onZoom = onZoom || (() => {});
    // FASE RPG-2 (aditivo): proveedor opcional de colores por facción.
    // Conquest no lo pasa y usa db como siempre; RPG inyecta el catálogo
    // de 15 sin tocar Factions.xml. Sin proveedor, comportamiento intacto.
    this.colorProvider = colorProvider || null;
    this.cam = camDefaults();
    const home = planets.find(p => !p.background) || planets[0];
    this.view = {
      x: home ? home.pos[0] : 0,
      y: home ? home.pos[1] : 0,
      z: this.cam.plane,
      zoom: 0,
      dir: 0,
      planet: -1,
      yaw: 0,
      pull: this.cam.pull,
      pullTo: this.cam.pull
    };
    this.selected = -1;
    this.hover = -1;
    this.owners = new Map();
    this.fleets = [];
    this.planetViews = [];
    this.idlers = [];
    this.disposed = false;
    this.frame = this.frame.bind(this);
    this.life = new AbortController();
    this._pickRay = new THREE.Raycaster();
    this._pickAt = new THREE.Vector2();
    this._pickC = new THREE.Vector3();
    this._pickHit = new THREE.Vector3();
    this._pickBall = new THREE.Sphere();
  }

  factionColor(owner) {
    if (this.colorProvider) {
      try {
        const c = this.colorProvider(owner);
        if (Array.isArray(c) && c.length >= 3 && c.every(Number.isFinite)) return c;
      } catch {
        /* cae a db */
      }
    }
    try {
      const f = db?.faction?.(owner);
      return rgb(f?.str('Color'));
    } catch {
      return [0.5, 0.5, 0.5];
    }
  }

  ownerOf(p) {
    if (this.owners.has(p.index)) return this.owners.get(p.index);
    try {
      return this.getOwner(p);
    } catch {
      return p.owner || null;
    }
  }

  setOwners(map) {
    this.owners = new Map(map || []);
    this.refreshMarker();
    this.drawLabels();
  }

  // FASE RPG-4 (aditivo): insignias por planeta sin reconstruir la escena.
  // Map(index -> {war, presences, fleet, inbound, bases}). Solo repinta etiquetas.
  setBadges(map) {
    this.badges = new Map(map || []);
    this.drawLabels();
  }

  // Planeta donde está el jugador (origen del viaje): triángulo invertido
  // animado color oro sobre el planeta. Visible también con zoom.
  setCurrent(i) {
    this.currentPlanet = Number.isInteger(i) && i >= 0 ? i : -1;
    this.drawLabels();
  }

  setPlanets(planets, routes = this.routes) {
    this.planets = planets;
    this.routes = routes;
    this.bounds = this.planetBounds();
    this.clampPan();
  }

  // Flotas abstractas compatibles: [{a, b, t, owner}] o [{planet, owner}].
  // Dibuja un punto de equipo sobre el planeta/origen y lo interpola en ruta.
  setFleets(fleets) {
    this.fleets = (fleets || []).slice();
  }

  lineFor(styleName) {
    try {
      if (!this.lines) return null;
      return this.lines.get(String(styleName || 'Default').toUpperCase()) || this.lines.get('DEFAULT') || null;
    } catch {
      return null;
    }
  }

  routeLook(route) {
    const g = { planets: this.planets };
    const a = this.ownerOf(g.planets[route.a]);
    const b = this.ownerOf(g.planets[route.b]);
    let faction = null;
    try {
      faction = db?.faction?.(a);
    } catch {
      faction = null;
    }
    let C = null;
    try {
      C = db?.constants;
    } catch {
      C = null;
    }
    const allied = (x, viewer) => same(x, viewer);
    let style = 'Neutral';
    try {
      style = routeStyle(a, b, faction, C, null, false, allied);
    } catch {
      style = 'Neutral';
    }
    const line = this.lineFor('Default');
    // Sin TradeRouteLines (p. ej. fallback), estilo neutro visible documentado.
    if (!line) return { style: 'Neutral', neutral: true, out: [0.5, 0.5, 0.5, 0.9], in: [0.7, 0.7, 0.7, 1], width: 2, mode: 'ADDITIVE', texture: 'W_galaxy_line_alpha.tga', spark: 'w_galaxy_dot.tga' };
    let out = routeSettings(line, style);
    if (!line?.sub?.('Settings_For_Faction')?.some(n => String(n.attrs?.Name || '').toUpperCase() === String(style || '').toUpperCase())) {
      try {
        out = routeSettings(line, routeStyle(a, b, faction, C, null, true, allied));
      } catch {
        /* mantener neutro */
      }
    }
    return out;
  }

  async init(onProgress = () => {}) {
    const container = this.container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    try {
      this.renderer.setPixelRatio(pixelRatio());
    } catch {
      this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    }
    this.renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    container.appendChild(this.renderer.domElement);
    this.labels = document.createElement('canvas');
    this.labels.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2';
    container.appendChild(this.labels);

    this.scene = new THREE.Scene();
    this.backgroundScene = new THREE.Scene();
    this.midgroundScene = new THREE.Scene();
    this.midforegroundScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 20000);
    this.camera.up.set(0, 0, 1);
    lighting.sunColor.value.setRGB(0.5, 0.5, 0.5);
    lighting.sunSpecular.value.setRGB(1, 1, 1);
    lighting.ambient.value.setRGB(0.05, 0.05, 0.05);
    try {
      for (const key of Object.keys(planetLighting)) planetLighting[key].value.copy(lighting[key].value);
    } catch {
      /* materiales aún no listos */
    }

    // Planetas originales: mismo modelo y colocación que Conquest.
    let done = 0;
    try {
      setPlanetTextureCap(PLANET_TEXTURE_CAP);
    } catch {
      /* sin tope disponible */
    }
    await Promise.all(
      this.planets.map(async (p, i) => {
        let inst = null;
        try {
          // Modelo galáctico original (el mismo que Conquest), no el de batalla.
          const file = p.type?.str?.(p.destroyed ? 'Destroyed_Galactic_Model_Name' : 'Galactic_Model_Name') || p.model || null;
          if (file) inst = await loadModel(file, { alts: p.background ? false : [0, 1, 2] }).catch(() => null);
        } catch {
          inst = null;
        }
        if (inst) {
          try {
            placeGalacticModel(inst.root, { pos: p.pos, type: p.type });
            if (p.type) new GalacticModelFade(inst, p.type, !!p.background);
          } catch {
            inst.root.position.set(p.pos[0], p.pos[1], p.pos[2] || 0);
          }
          const scene = p.type?.bool?.('In_Background')
            ? this.backgroundScene
            : p.type?.bool?.('In_Midground')
              ? this.midgroundScene
              : p.type?.bool?.('In_Midforeground')
                ? this.midforegroundScene
                : this.scene;
          scene.add(inst.root);
          if (scene === this.scene) inst.root.userData.cull = true;
        }
        let name = p.name;
        try {
          name = (p.type && db?.t?.(p.type.str('Text_ID'))) || p.name;
        } catch {
          /* nombre tal cual */
        }
        this.planetViews[i] = { inst, name, show: !p.background };
        onProgress(`Placing the planets (${++done}/${this.planets.length})`);
      })
    ).finally(() => {
      try {
        setPlanetTextureCap(0);
      } catch {
        /* nada */
      }
    });

    // Marcador de selección original (tinte por facción).
    try {
      this.marker = await loadModel('w_planet_select_neutral.alo').catch(() => null);
    } catch {
      this.marker = null;
    }
    if (this.marker) {
      this.marker.root.visible = false;
      this.scene.add(this.marker.root);
      this.marker.root.traverse(o => {
        if (o.isMesh) {
          try {
            const own = o.material.clone();
            for (const k in o.material.uniforms) if (!['diffuse', 'emissive', 'specular'].includes(k)) own.uniforms[k] = o.material.uniforms[k];
            o.material = own;
            o.userData.baseColors = ['diffuse', 'emissive', 'specular'].map(k => o.material.uniforms?.[k]?.value.clone());
          } catch {
            /* marcador sin tinte */
          }
        }
      });
    }

    this.buildRoutes();
    this.bounds = this.planetBounds();
    this.clampPan();
    this.fit();
    this.bindInput();
    this.resize = () => this.fit();
    addEventListener('resize', this.resize, { signal: this.life.signal });
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  buildRoutes() {
    const blendOf = L => (/ADDITIVE$/.test(L.mode) ? THREE.AdditiveBlending : /MODULATE$/.test(L.mode) ? THREE.MultiplyBlending : L.mode === 'OPAQUE' ? THREE.NoBlending : THREE.NormalBlending);
    this.routeItems = [];
    for (const r of this.routes) {
      const look = this.routeLook(r);
      const A = this.planets[r.a]?.pos;
      const B = this.planets[r.b]?.pos;
      if (!A || !B) continue;
      this.routeItems.push({ r, look, A, B, axes: routeAxes(A, B), ticks: 0, clock: 0, lastZoom: -1, owners: '' });
    }
    this.routeBatches?.clear?.();
    this.routeBatches = new RouteBatches(this.scene, name => loadTexture(name, { repeat: false }), blendOf);
    this.routeBatches.build(this.routeItems);
  }

  refreshRoutes() {
    if (!this.routeItems) return;
    let rebuild = false;
    for (const rt of this.routeItems) {
      const owners = `${this.ownerOf(this.planets[rt.r.a])}|${this.ownerOf(this.planets[rt.r.b])}`;
      if (owners === rt.owners) continue;
      const was = this.routeBatches.key(rt.look);
      rt.owners = owners;
      rt.look = this.routeLook(rt.r);
      if (this.routeBatches.key(rt.look) !== was) rebuild = true;
    }
    if (rebuild) this.routeBatches.build(this.routeItems);
  }

  updateRoutes(real, zoom) {
    const B = this.routeBatches;
    if (!B) return;
    for (const rt of this.routeItems) {
      const visible = this.isVisible(this.planets[rt.r.a]) && this.isVisible(this.planets[rt.r.b]);
      const L = rt.look;
      const map = rt.quad.group.mesh.material.uniforms.map.value;
      const width = L.width > 0 ? L.width : map?.image?.height || 1;
      const r = L.out[0] + (L.in[0] - L.out[0]) * zoom;
      const gr = L.out[1] + (L.in[1] - L.out[1]) * zoom;
      const bl = L.out[2] + (L.in[2] - L.out[2]) * zoom;
      const opacity = L.out[3] + (L.in[3] - L.out[3]) * zoom;
      B.setQuad(rt, visible ? width : 0, r, gr, bl, opacity);
      const sparks = visible && !L.neutral && zoom < 1;
      if (!sparks) {
        B.setSparkColor(rt, 0, 0, 0, 0);
        continue;
      }
      B.setSparkColor(rt, Math.floor(r * 0.7 * 255) / 255, Math.floor(gr * 0.7 * 255) / 255, Math.floor(bl * 0.7 * 255) / 255, Math.floor(opacity * 0.7 * 255) / 255);
      rt.clock += real;
      const n = Math.floor(rt.clock * 30);
      rt.clock -= n / 30;
      rt.ticks = (rt.ticks + n) % 50;
      B.moveSparks(rt, rt.ticks);
    }
    B.flush();
  }

  planetBounds() {
    const ps = this.planets.filter(p => !p.background);
    if (!ps.length) return { x0: -100, x1: 100, y0: -100, y1: 100 };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of ps) {
      x0 = Math.min(x0, p.pos[0]);
      x1 = Math.max(x1, p.pos[0]);
      y0 = Math.min(y0, p.pos[1]);
      y1 = Math.max(y1, p.pos[1]);
    }
    const mx = ((x1 - x0) / 2) * 0.15 + 10;
    const my = ((y1 - y0) / 2) * 0.15 + 10;
    return { x0: x0 - mx, x1: x1 + mx, y0: y0 - my, y1: y1 + my };
  }

  clampPan() {
    const v = this.view;
    const b = this.bounds || { x0: -1000, x1: 1000, y0: -1000, y1: 1000 };
    v.x = Math.min(b.x1, Math.max(b.x0, v.x));
    v.y = Math.min(b.y1, Math.max(b.y0, v.y));
  }

  fit() {
    if (!this.renderer || !this.container) return;
    const w = this.container.clientWidth || innerWidth;
    const h = this.container.clientHeight || innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.fov = (2 * Math.atan(Math.tan(Math.atan(0.5) / 2) / this.camera.aspect)) / DEG;
    this.camera.updateProjectionMatrix();
    const r = Math.min(devicePixelRatio || 1, 2);
    this.labels.width = w * r;
    this.labels.height = h * r;
    this.labels.style.width = w + 'px';
    this.labels.style.height = h + 'px';
    this.drawLabels();
  }

  overlayPoint(pos, dx = 0, dy = 0) {
    const v = new THREE.Vector3(pos[0] + dx, pos[1] + dy, pos[2] || 0).project(this.camera);
    if (v.z > 1) return null;
    const w = this.container.clientWidth || innerWidth;
    const h = this.container.clientHeight || innerHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
  }

  drawLabels() {
    const cv = this.labels;
    if (!cv || !this.camera) return;
    const ctx = cv.getContext('2d');
    const r = Math.min(devicePixelRatio || 1, 2);
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    this.nameHits = [];
    if (this.view.zoom <= 0.35) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const p of this.planets) {
      if (p.background || !this.isVisible(p)) continue;
      const at = this.overlayPoint(p.pos, 14, -14);
      if (!at) continue;
      const owner = this.ownerOf(p);
      const col = this.factionColor(owner);
      const css = `rgb(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)})`;
      const badge = this.badges?.get?.(p.index) || null;
      const base = this.planetViews[p.index]?.name || p.name;
      // Sufijos RPG configurables: presencia no territorial, bases, flotas.
      // El color del dueño se conserva siempre; la guerra solo añade tag rojo + anillo.
      let suffix = '';
      if (badge?.inbound > 0) suffix += ` →${badge.inbound}`;
      else if (badge?.fleet > 0) suffix += ` ·F${badge.fleet}`;
      if (badge?.presences > 0) suffix += ` +${badge.presences}`;
      if (badge?.bases > 0) suffix += ` ◆${badge.bases}`;
      const warTag = badge?.war ? ' [WAR]' : '';
      const label = base + suffix;
      ctx.font = '12px monospace';
      const w = ctx.measureText(label + warTag).width;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(at.x - 2, at.y - 9, w + 4, 18);
      ctx.fillStyle = css;
      ctx.fillText(label, at.x, at.y);
      if (warTag) {
        const wBase = ctx.measureText(label).width;
        ctx.fillStyle = '#ff6a55';
        ctx.fillText(warTag, at.x + wBase, at.y);
      }
      // Punto de dueño + anillo de conflicto (RPG) junto a la etiqueta.
      ctx.beginPath();
      ctx.arc(at.x - 8, at.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = css;
      ctx.fill();
      // Puntos de influencia: cada facción presente colorea su punto.
      // El color se resuelve como el del dueño (db para las 3 originales,
      // catálogo para las 12 nuevas). Máx 3 para no saturar.
      (badge?.presenceIds || []).slice(0, 3).forEach((fid, n) => {
        const pc = this.factionColor(fid);
        ctx.beginPath();
        ctx.arc(at.x - 15 - n * 7, at.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${Math.round(pc[0] * 255)},${Math.round(pc[1] * 255)},${Math.round(pc[2] * 255)})`;
        ctx.fill();
      });
      if (badge?.war) {
        ctx.beginPath();
        ctx.arc(at.x - 8, at.y, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff6a55';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      this.nameHits.push({ x: at.x - 2, y: at.y - 9, w: w + 4, h: 18, i: p.index });
    }
    } // fin etiquetas (ocultas con zoom)
    // Marcador de posición actual: triángulo invertido animado (oro), doble
    // tamaño, siempre ARRIBA del planeta. Con zoom se ancla arriba en
    // pantalla (el planeta llena la vista); sin zoom, sobre su etiqueta.
    try {
      const ci = this.currentPlanet;
      const cp = Number.isInteger(ci) && ci >= 0 ? this.planets[ci] : null;
      if (cp && !cp.background && this.isVisible(cp)) {
        const at = this.overlayPoint(cp.pos, 0, 0);
        if (at) {
          const W = this.container.clientWidth || innerWidth;
          const H = this.container.clientHeight || innerHeight;
          const bob = Math.sin(Date.now() / 240) * 4;
          let mx = at.x;
          let my = at.y - 52 + bob;
          if (this.view.zoom > 0.6) {
            mx = Math.min(Math.max(at.x, 80), W - 80);
            my = H * 0.12 + bob;
          }
          ctx.fillStyle = '#f0d64a';
          ctx.beginPath();
          ctx.moveTo(mx - 16, my - 12);
          ctx.lineTo(mx + 16, my - 12);
          ctx.lineTo(mx, my + 10);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,.65)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    } catch { /* marcador opcional */ }
  }

  pick(sx, sy) {
    const w = this.container.clientWidth || innerWidth;
    const h = this.container.clientHeight || innerHeight;
    if (this.view.zoom === 0 && (this.nameHits || []).find(n => sx >= n.x && sx <= n.x + n.w && sy >= n.y && sy <= n.y + n.h)) {
      const label = (this.nameHits || []).find(n => sx >= n.x && sx <= n.x + n.w && sy >= n.y && sy <= n.y + n.h);
      const p = this.planets[label.i];
      if (p && !p.background && p.selectable !== false) return label.i;
    }
    const ray = this._pickRay;
    ray.setFromCamera(this._pickAt.set((sx / w) * 2 - 1, -(sy / h) * 2 + 1), this.camera);
    let best = -1;
    let bestD = Infinity;
    this.planets.forEach((p, i) => {
      if (p.background || p.selectable === false) return;
      let r = PLANET_RADIUS;
      try {
        r = p.type?.num?.('Mouse_Collide_Override_Sphere_Radius', 0) || p.type?.num?.('Scale_Factor', 1) * PLANET_RADIUS || (p.radius ?? PLANET_RADIUS);
      } catch {
        r = p.radius ?? PLANET_RADIUS;
      }
      this._pickC.set(p.pos[0], p.pos[1], p.pos[2] || 0);
      if (ray.ray.intersectSphere(this._pickBall.set(this._pickC, r), this._pickHit)) {
        const d = this._pickHit.distanceTo(ray.ray.origin);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    });
    return best;
  }

  select(i) {
    this.selected = i;
    const m = this.marker;
    if (m) {
      m.root.visible = i >= 0;
      if (i >= 0) m.root.position.set(...this.planets[i].pos);
    }
    this.refreshMarker();
    // En RPG seleccionar solo informa y propone destino: sin conquista, sin
    // órdenes, sin señales de historia.
    this.onSelect(i);
  }

  refreshMarker() {
    const m = this.marker;
    const p = this.planets[this.selected];
    if (!m || !p) return;
    const col = this.factionColor(this.ownerOf(p));
    m.root.traverse(o => {
      const u = o.isMesh && o.material.uniforms;
      const base = o.userData.baseColors;
      if (u && base) {
        ['diffuse', 'emissive', 'specular'].forEach((k, n) => {
          if (u[k] && base[n]) u[k].value.copy(base[n]).multiply(new THREE.Color(col[0], col[1], col[2]));
        });
      }
    });
  }

  orientMarker() {
    const m = this.marker;
    const p = this.planets[this.selected];
    if (!m || !p) return;
    const f = (this.markerF ||= new THREE.Vector3()).copy(this.camera.position).sub(m.root.position).normalize();
    const r = (this.markerR ||= new THREE.Vector3()).set(-f.y, f.x, 0);
    if (r.lengthSq() < 1e-12) return;
    r.normalize();
    const u = (this.markerU ||= new THREE.Vector3()).crossVectors(f, r).normalize();
    m.root.quaternion.setFromRotationMatrix((this.markerBasis ||= new THREE.Matrix4()).makeBasis(r, u, f));
  }

  focusPlanet(i) {
    const p = this.planets[i];
    const v = this.view;
    if (!p || p.background) return false;
    if (v.zoom > 0 || v.dir > 0) {
      this.zoomIn(i);
      return true;
    }
    v.x = p.pos[0];
    v.y = p.pos[1];
    v.z = this.cam.plane;
    this.select(i);
    return true;
  }

  zoomIn(i) {
    const v = this.view;
    if (v.zoom > 0 && v.planet === i) {
      if (v.dir < 0) v.dir = 1;
      return;
    }
    v.planet = i;
    v.dir = 1;
    this.select(i);
    this.onZoom(true, i);
  }

  zoomOut() {
    const v = this.view;
    if (v.zoom === 0 && v.dir === 0) return;
    v.dir = -1;
    this.onZoom(false, v.planet);
  }

  toggleZoom() {
    if (this.selected < 0 || this.view.dir) return;
    if (this.view.zoom === 0) this.zoomIn(this.selected);
    else this.zoomOut();
  }

  zoomMap(steps) {
    const v = this.view;
    const base = this.cam.pull;
    const lo = base * 0.4;
    const hi = base * 2.5;
    const to = Math.min(hi, Math.max(lo, (v.pullTo ?? base) * Math.pow(1.25, steps)));
    if (to === v.pullTo) return false;
    v.pullTo = to;
    return true;
  }

  planeAt(sx, sy, out = new THREE.Vector3()) {
    const w = this.container.clientWidth || innerWidth;
    const h = this.container.clientHeight || innerHeight;
    const ray = (this.planeRay ||= new THREE.Raycaster());
    ray.setFromCamera(new THREE.Vector2((sx / w) * 2 - 1, -(sy / h) * 2 + 1), this.camera);
    const plane = (this.plane ||= new THREE.Plane(new THREE.Vector3(0, 0, 1), 0));
    plane.constant = -(this.view.z ?? this.cam.plane);
    return ray.ray.intersectPlane(plane, out);
  }

  anchorZoom(sx, sy) {
    const at = this.planeAt(sx, sy);
    this.view.anchor = at ? { sx, sy, x: at.x, y: at.y } : null;
  }

  dragPan(dx, dy) {
    if (!dx && !dy) return;
    const w = this.container.clientWidth || innerWidth;
    const h = this.container.clientHeight || innerHeight;
    const k = (1000 * this.cam.dragFactor * (this.view.pull ?? this.cam.pull)) / this.cam.pull;
    const sx = (dx / w) * k;
    const sy = (dy / h) * k;
    const c = Math.cos(this.view.yaw || 0);
    const s = Math.sin(this.view.yaw || 0);
    this.panBy(-(sx * c + sy * s), sy * c - sx * s);
  }

  orbitBy(dx, dy) {
    const v = this.view;
    v.yaw = ((v.yaw || 0) - dx * 0.005) % (Math.PI * 2);
    v.pitch = Math.min(-5, Math.max(-89, (v.pitch ?? this.cam.pitch) - (dy * 0.005) / DEG));
  }

  panBy(dx, dy) {
    const v = this.view;
    const x = v.x;
    const y = v.y;
    v.x += dx;
    v.y += dy;
    this.clampPan();
    if (v.anchor) {
      v.anchor.x += v.x - x;
      v.anchor.y += v.y - y;
    }
  }

  panFree() {
    const v = this.view;
    return v.dir < 0 || (v.zoom === 0 && v.dir === 0);
  }

  bindInput() {
    const el = this.renderer.domElement;
    const on = (target, ev, fn, opts) => target.addEventListener(ev, fn, { ...(opts || {}), signal: this.life.signal });
    on(el, 'pointerdown', e => {
      if (e.button === 2 || e.button === 1) {
        this.drag = { x: e.clientX, y: e.clientY };
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* nada */
        }
        return;
      }
      if (e.button !== 0) return;
      // Ctrl+click arrastra órbita; click simple selecciona (RPG: sin conquista).
      if (e.ctrlKey || e.metaKey) {
        this.orbitDrag = { x: e.clientX, y: e.clientY, on: true };
        return;
      }
      this.downAt = { x: e.clientX, y: e.clientY };
    });
    on(el, 'pointermove', e => {
      if (this.orbitDrag?.on) {
        this.orbitBy(e.clientX - this.orbitDrag.x, e.clientY - this.orbitDrag.y);
        this.orbitDrag.x = e.clientX;
        this.orbitDrag.y = e.clientY;
        return;
      }
      if (this.drag && this.panFree()) {
        // Compensar posición dentro del contenedor para drag exacto.
        this.dragPan(e.clientX - this.drag.x, e.clientY - this.drag.y);
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
      }
    });
    on(el, 'pointerup', e => {
      if (e.button === 2 || e.button === 1) {
        this.drag = null;
        return;
      }
      if (this.orbitDrag) {
        this.orbitDrag = null;
        return;
      }
      if (e.button === 0 && this.downAt) {
        const moved = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
        this.downAt = null;
        if (moved > 6) return;
        const r = el.getBoundingClientRect();
        this.select(this.pick(e.clientX - r.left, e.clientY - r.top));
      }
    });
    on(el, 'wheel', e => {
      e.preventDefault();
      if (e.deltaY < 0 && this.view.dir < 0 && this.view.planet >= 0) this.zoomIn(this.view.planet);
      else if (e.deltaY > 0 && this.view.dir > 0) this.zoomOut();
      else if (e.deltaY < 0 && this.zoomMap(-1)) {
        this.anchorZoom(e.clientX, e.clientY);
        // Acercar con la rueda hasta un planeta entra en su vista (igual que
        // el doble clic): si no, se mira de cerca sin dossier. Se usa el
        // planeta bajo el cursor y, si no hay, el seleccionado.
        try {
          const v = this.view;
          if (v.dir === 0 && v.zoom === 0) {
            const r = el.getBoundingClientRect();
            let i = this.pick(e.clientX - r.left, e.clientY - r.top);
            if (i < 0) i = this.selected;
            const pl = i >= 0 ? this.planets[i] : null;
            if (pl && !pl.background && pl.selectable !== false) {
              let pr = PLANET_RADIUS;
              try {
                pr = pl.type?.num?.('Scale_Factor', 1) * PLANET_RADIUS || pl.radius || PLANET_RADIUS;
              } catch {
                pr = pl.radius || PLANET_RADIUS;
              }
              const dx = this.camera.position.x - pl.pos[0];
              const dy = this.camera.position.y - pl.pos[1];
              const dz = this.camera.position.z - (pl.pos[2] || 0);
              if (dx * dx + dy * dy + dz * dz < (pr * 9) * (pr * 9)) this.zoomIn(i);
            }
          }
        } catch { /* acercamiento manual sin ficha */ }
      } else if (e.deltaY > 0 && this.zoomMap(1)) this.anchorZoom(e.clientX, e.clientY);
    }, { passive: false });
    on(el, 'dblclick', e => {
      const r = el.getBoundingClientRect();
      const i = this.pick(e.clientX - r.left, e.clientY - r.top);
      if (i >= 0) this.zoomIn(i);
    });
    on(window, 'keydown', e => {
      if (e.code === 'Escape') {
        if (this.view.zoom !== 0 || this.view.dir !== 0) this.zoomOut();
        else if (this.selected >= 0) this.select(-1);
        // En reposo (sin zoom ni selección), Escape es del menú de la app.
        else if (typeof this.onEscapeKey === 'function') this.onEscapeKey();
        else this.select(-1);
      }
      if (e.code === 'Enter' && this.selected >= 0) this.toggleZoom();
    });
    on(el, 'contextmenu', e => e.preventDefault());
  }

  placeCamera() {
    const v = this.view;
    const cm = this.cam;
    const k = smooth(v.zoom);
    const p = this.planets[v.planet];
    let tx = v.x;
    let ty = v.y;
    let tz = v.z ?? cm.plane;
    let pull = v.pull ?? cm.pull;
    let pitch = v.pitch ?? cm.pitch;
    if (p && k > 0) {
      let r = PLANET_RADIUS;
      try {
        r = p.type?.num?.('Scale_Factor', 1) * PLANET_RADIUS || p.radius || PLANET_RADIUS;
      } catch {
        r = p.radius || PLANET_RADIUS;
      }
      const o = cm.zoomOffset;
      const oc = Math.cos(v.yaw || 0);
      const os = Math.sin(v.yaw || 0);
      const ox = o[0] * oc - o[1] * os;
      const oy = o[0] * os + o[1] * oc;
      tx += (p.pos[0] + ox * r - tx) * k;
      ty += (p.pos[1] + oy * r - ty) * k;
      tz += ((p.pos[2] || 0) + o[2] * r - tz) * k;
      pull += (r * cm.zoomPull - pull) * k;
      pitch += (cm.zoomPitch - pitch) * k;
    }
    const a = -pitch * DEG;
    const yc = Math.cos(v.yaw || 0);
    const ys = Math.sin(v.yaw || 0);
    const back = Math.cos(a) * pull;
    this.camera.position.set(tx + ys * back, ty - yc * back, tz + Math.sin(a) * pull);
    this.camera.lookAt(tx, ty, tz);
    return k;
  }

  cullPlanets() {
    const cam = this.camera;
    const frustum = (this.cullFrustum ||= new THREE.Frustum());
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix((this.cullMatrix ||= new THREE.Matrix4()).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const o of this.scene.children) {
      const d = o.userData;
      if (!d.cull) continue;
      d.culled = false;
      if (!d.cullSphere) {
        o.updateMatrixWorld(true);
        d.cullSphere = new THREE.Box3().setFromObject(o).getBoundingSphere(new THREE.Sphere());
        d.cullSphere.radius *= 1.5;
      }
      d.culled = d.cullSphere.radius > 0 && !frustum.intersectsSphere(d.cullSphere);
    }
  }

  updateFleetMarkers() {
    // Marcadores abstractos RPG: esfera pequeña con color de facción.
    // Reutiliza la escena original; no sustituye fleetView de Conquest.
    if (!this.fleetGroup) {
      this.fleetGroup = new THREE.Group();
      this.scene.add(this.fleetGroup);
    }
    while (this.fleetGroup.children.length < this.fleets.length) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      this.fleetGroup.add(m);
    }
    while (this.fleetGroup.children.length > this.fleets.length) {
      const m = this.fleetGroup.children.pop();
      m.geometry.dispose();
      m.material.dispose();
    }
    this.fleets.forEach((f, i) => {
      const m = this.fleetGroup.children[i];
      const col = this.factionColor(f.owner);
      m.material.color.setRGB(col[0], col[1], col[2]);
      const A = this.planets[f.a ?? f.from ?? f.at]?.pos;
      const B = this.planets[f.b ?? f.to ?? f.at]?.pos;
      if (A && B && f.t !== undefined) {
        m.position.set(A[0] + (B[0] - A[0]) * f.t, A[1] + (B[1] - A[1]) * f.t, (A[2] || 0) + ((B[2] || 0) - (A[2] || 0)) * f.t);
      } else if (A) {
        m.position.set(A[0] + 18, A[1] + 10, A[2] || 0);
      } else {
        m.visible = false;
      }
    });
  }

  frame(now) {
    if (this.disposed) return;
    requestAnimationFrame(this.frame);
    const elapsed = Math.max(0, (now - this.last) / 1000);
    const real = Math.min(0.1, elapsed);
    this.last = now;
    const v = this.view;
    if (v.dir) {
      v.zoom = Math.max(0, Math.min(1, v.zoom + (v.dir * real) / this.cam.zoomTime));
      if (v.zoom === 0 || v.zoom === 1) {
        if (v.zoom === 0) v.planet = -1;
        v.dir = 0;
      }
    }
    if (v.pullTo !== undefined && v.pull !== v.pullTo) {
      v.pull += (v.pullTo - v.pull) * Math.min(1, real * 10);
      if (Math.abs(v.pullTo - v.pull) < 0.5) v.pull = v.pullTo;
    }
    const zoom = this.placeCamera();
    const A = v.anchor;
    if (A) {
      const at = v.zoom === 0 && v.dir === 0 ? this.planeAt(A.sx, A.sy, (this.anchorHit ||= new THREE.Vector3())) : null;
      if (at) {
        v.x += A.x - at.x;
        v.y += A.y - at.y;
        this.clampPan();
        this.placeCamera();
      }
      if (!at || v.pull === v.pullTo) v.anchor = null;
    }
    try {
      planetClock.value = (planetClock.value + real) % 28800;
    } catch {
      /* reloj visual opcional */
    }
    this.cullPlanets();
    for (const a of this.idlers) {
      try {
        if (a.inst.root.userData.culled && !a.onFrame) a.advance(real);
        else a.step(real);
      } catch {
        /* animación opcional */
      }
    }
    this.refreshRoutes();
    this.updateRoutes(real, zoom);
    this.updateFleetMarkers();
    this.orientMarker();
    renderGalacticScenes(this.renderer, this.camera, this.scene, this.backgroundScene, this.midgroundScene, this.midforegroundScene);
    if (!this._labelAt || now - this._labelAt > 250) {
      this._labelAt = now;
      this.drawLabels();
    }
  }

  dispose() {
    this.disposed = true;
    this.life.abort();
    if (this.resize) removeEventListener('resize', this.resize);
    try {
      this.routeBatches?.clear?.();
    } catch {
      /* nada */
    }
    const R = this.renderer;
    if (R?.isWebGLRenderer) {
      try {
        releaseRenderer(R);
      } catch {
        /* nada */
      }
      try {
        R.dispose();
      } catch {
        /* nada */
      }
      try {
        R.forceContextLoss();
      } catch {
        /* nada */
      }
    } else {
      try {
        R?.dispose?.();
      } catch {
        /* nada */
      }
    }
    try {
      this.labels?.remove();
    } catch {
      /* nada */
    }
    try {
      if (R?.domElement?.parentElement === this.container) R.domElement.remove();
    } catch {
      /* nada */
    }
  }
}
