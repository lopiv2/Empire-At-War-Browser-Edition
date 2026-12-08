// HITO 2 + HITO 3 - standalone explore prototype.
//
// Renders generated terrain (gen.js) with the untouched engine material
// pipeline (buildTerrain) and walks it with a provisional third-person
// avatar. Two modes:
//   n <= 128: one buildTerrain mesh (HITO 2 prototype path, unchanged).
//   n >  128: streamed chunk meshes sharing ONE engine-built material,
//             field generated off-thread, LRU eviction, LOD, scatter
//             (HITO 3). Height/surface queries still run through the
//             engine's heightAt/surfaceAt over the global field.
//
// Third-person tuning (speeds, jump, gravity) mirrors shooter.js constants
// (FOOT/JUMP/GRAVITY); the avatar and the two locals wear authored ALO
// infantry figures (same models + ALA clips as the land battles) once the
// game data loads, with the old capsules as offline fallback.
import { CELL as GEN_CELL, MAX_SIZE } from './gen.js';
import { CHUNK_CELLS, LOAD_RADIUS, keyOf, chunkOf, selectChunks, sliceField, chunkArrays, pruneCache } from './chunks.js';
import { SCATTER_BUDGET, scatterChunk, buildRockVariants, buildScatterMesh, scatterProps, PROP_BUDGET } from './scatter.js';

const WALK = 60; // world units/s (CELL = 20, so ~3 cells/s)
const RUN = 140; // Shift sprint
const JUMP_VEL = 70; // shooter.js JUMP
const GRAVITY = 190; // shooter.js GRAVITY
const EYE_BACK = 95; // chase camera distance behind the avatar
const EYE_UP = 48; // chase camera height above the avatar
const SOLDIER_H = 38; // target figure height in world units (~capsule height)
// Hangar foot camera (spaceshooter.js FOOT): boom shortens to `aim` while
// firing, and the eye slides `side` (in heights) over the shoulder.
const FOOT_AIM = 1 - 0.55,
  FOOT_SIDE = SOLDIER_H * 0.3;
// Wrap an angle difference to [-PI, PI] for the body-turn lerp.
const wrapAngle = a => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const CHUNK_BUILD_PER_FRAME = 2; // mesh build budget: no hitches while walking

// HITO 4 demo tuning (fixed barter prices; the HITO 5 market replaces them).
const RATION_HEAL = 40;
const JUMP_COST = 10;
const SPRINT_DRAIN = 12; // energy/s while sprinting
const ENERGY_REGEN = 8; // energy/s otherwise
const INTERACT_REACH = 130; // world units: talk/pickup radius
const SETTLERS = 'SETTLERS'; // demo faction for the locals
const HOLD_TIME = 0.8; // seconds holding E/R to confirm (AC/FF-style ring)
const DAY_LENGTH = 480; // seconds per full sky turn + sun arc (demo tuning, not vanilla)
const SKY_YAW_RATE = (Math.PI * 2) / DAY_LENGTH; // slow dome spin, same clock as the tint arc

// Reference authored maps whose environments (light rig + land skies) dress
// generated terrain of the matching biome. Same skies the battles use.
const REFERENCE_MAPS = {
  arid: '_LAND_PLANET_TATOOINE_02.TED',
  snow: '_LAND_PLANET_HOTH_02.TED'
};

/**
 * Dresses the scene with a real authored environment: light rig, fog and
 * the land skydome model. Mirrors LandGame.applyEnvironment()
 * (public/js/game/landgame.js): first landSkies entry, skydome-shader
 * meshes get skyMaterial(), the rest render depthless behind everything.
 * The engine type database is loaded first (same loadGameData() call the
 * battles use): environment landSkies resolve through db.type().
 * Returns null when the reference map cannot load (plain bg color remains).
 */
let dbReady = null;
async function buildReferenceSky(THREE, biome, ref = null) {
  const status = [`map=${(ref && ref.mapFile) || REFERENCE_MAPS[biome]}`];
  const done = extra => {
    const report = { ...extra, status: status.join(' | ') };
    console.info('[explore-sky]', report.status);
    try {
      window.__swrSkyStatus = report;
    } catch {}
    return report;
  };
  try {
    const [{ db, loadGameData }, { loadMap }, { loadModel, lighting, setPlanetEnvironment }, { loadALO }, { skyMaterial, drawSky }] =
      await Promise.all([
        import('../../gamedata.js'),
        import('../../ted.js'),
        import('../../model.js'),
        import('../../alo.js'),
        import('../../game/terrain.js')
      ]);
    dbReady ||= loadGameData(() => {});
    await dbReady;
    status.push(`db types=${db.types.size}`);
    const map = (ref && ref.map) || (await loadMap(REFERENCE_MAPS[biome]));
    status.push(`envs=${(map.environments || []).length}`);
    const env = (map.environments || []).find(e => e.name !== 'Cinematic') || map.environments[0] || map.environment;
    if (!env) return done({ sky: null, ticks: [], drawSky: null, name: 'none', meshes: 0, reason: 'no-environment' });
    setPlanetEnvironment(env);
    const [sun, f1, f2] = env.lights;
    const n = v => new THREE.Vector3(...v).normalize();
    lighting.sunDir.value.copy(n(sun.dir));
    lighting.sunColor.value.setRGB(...sun.color.map(c => c * 1.6));
    lighting.sunSpecular.value.setRGB(...(sun.specular || [1, 1, 1]).map(c => c * 2 * (sun.intensity ?? 0.5)));
    lighting.fillDir.value.copy(n(f1.dir).add(n(f2.dir)).normalize());
    lighting.fillColor.value.setRGB(...f1.color.map((c, i) => (c + f2.color[i]) * 0.8));
    lighting.fillColor2.value.setRGB(0, 0, 0);
    lighting.fillWrap.value = 0;
    lighting.ambient.value.setRGB(...env.ambient.map(c => Math.max(c, 0.25)));
    lighting.shadowTint.value.setRGB(-1, -1, -1);

    const sky = new THREE.Scene();
    const ticks = [];
    status.push(
      `landSkies=${(env.landSkies || []).length}${(env.landSkies || []).map(t => t.name).join(',') ? ` (${(env.landSkies || []).map(t => t.name).join(',')})` : ''}`
    );
    for (const type of env.landSkies || []) {
      const file = type.str('Land_Model_Name');
      status.push(`model=${file}`);
      const inst = await loadModel(file).catch(e => {
        status.push(`loadModel failed: ${e.message}`);
        return null;
      });
      if (!inst) continue;
      inst.root.scale.setScalar(type.num('Scale_Factor', 1));
      const [ax, az] = env.skyAngles?.[type.name.toUpperCase()] || [0, 0];
      inst.root.quaternion
        .setFromEuler(new THREE.Euler((ax * Math.PI) / 180, 0, (az * Math.PI) / 180, 'ZYX'))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
      const data = await loadALO(file).catch(() => null);
      const domes = new Map(
        (data ? data.meshes : [])
          .filter(m => /skydome/i.test(m.subs[0]?.material.shader || ''))
          .map(m => [m.name.toUpperCase(), m.subs[0].material.params])
      );
      for (const [name, node] of inst.meshByName)
        node.traverse(o => {
          if (!o.isMesh) return;
          const params = domes.get(name);
          if (params) {
            o.material = skyMaterial(params);
            ticks.push(o.material.userData.tick);
          } else {
            const src = o.material;
            o.material = src.clone();
            if (src.uniforms?.map) o.material.uniforms.map.value = src.uniforms.map.value;
            o.material.depthTest = false;
            o.material.depthWrite = false;
          }
          o.frustumCulled = false;
        });
      sky.add(inst.root);
      status.push(`domes=${[...inst.meshByName.keys()].length} meshes, skydome-shaders=${ticks.length}`);
      break;
    }
    // Snapshot the authored rig: the sun arc below lerps around it.
    // Uniform objects (not values) so the tick writes hit the GPU live.
    const bases = {
      sunColor: lighting.sunColor.value.clone(),
      fillColor: lighting.fillColor.value.clone(),
      ambient: lighting.ambient.value.clone(),
      fogTint: lighting.fogTint.value.clone()
    };
    const uniforms = { sunColor: lighting.sunColor, fillColor: lighting.fillColor, ambient: lighting.ambient, fogTint: lighting.fogTint };
    const spinners = [];
    for (const d of sky.children) spinners.push({ node: d, base: d.quaternion.clone() });
    return done({
      sky,
      ticks,
      drawSky,
      name: env.name || REFERENCE_MAPS[biome],
      meshes: sky.children.length,
      bases,
      uniforms,
      spinners,
      spin: 0
    });
  } catch (e) {
    return done({ sky: null, ticks: [], drawSky: null, name: 'none', meshes: 0, reason: e.message });
  }
}

// ALO soldier figure for avatar + NPCs (preview): the same authored
// infantry models + ALA clips the land battles use (land.js memberAssets),
// instead of the placeholder capsules. Battlefront (shooter.js) goes one
// step further and drives the same skeletons with the procedural SoldierRig
// for close soldiers; here plain IDLE/MOVE clips are enough to see how the
// characters sit in the world, and the rig can be dropped in next.
async function soldierFigure(typeNames, faction) {
  try {
    const [{ db, loadGameData }, { loadModel }, { loadALA, AnimState, animName }] = await Promise.all([
      import('../../gamedata.js'),
      import('../../model.js'),
      import('../../ala.js')
    ]);
    dbReady ||= loadGameData(() => {});
    await dbReady;
    let type = null;
    // Hardcoded infantry pick (back to the Rebel/Stormtrooper that moved):
    // the hangar crewOf() pilot pick is out, its anims left the figure frozen.
    for (const n of typeNames || []) {
      try {
        type = db.type(n);
      } catch {}
      if (type) break;
    }
    if (!type) {
      for (const t of db.types.values()) {
        try {
          if (t.str('Land_Model_Name') && (t.categories?.() || new Set()).has('INFANTRY')) {
            type = t;
            break;
          }
        } catch {}
      }
    }
    if (!type) return null;
    const file = (type.str('Land_Model_Name') || '').trim();
    if (!file) return null;
    let over = '';
    try {
      const v = type.raw('Land_Model_Anim_Override');
      if (v) for (let i = v.length - 1; i >= 0; i--) if (v[i]) over = v[i];
    } catch {}
    const base = file.replace(/\.alo$/i, '');
    const clipOf = async kind => {
      for (const name of [over, file, 'MOV_' + base, 'MOV_E' + base.slice(1)]) {
        if (!name) continue;
        try {
          const a = await Promise.resolve(loadALA(animName(name, kind))).catch(() => null);
          if (a) return a;
        } catch {}
      }
      return null;
    };
    const inst = await loadModel(file).catch(() => null);
    if (!inst) return null;
    const [idle, move, attackidle, attack] = await Promise.all(['IDLE', 'MOVE', 'ATTACKIDLE', 'ATTACK'].map(clipOf));
    // The soldier's real blaster bolt (what Battlefront draws): first visible
    // projectile of its Projectile_Types, so length/width/tint/speed match.
    let proj = null;
    try {
      for (const n of type.list('Projectile_Types')) {
        let p = null;
        try {
          p = db.type(n);
        } catch {}
        if (!p) continue;
        const pfile = (p.str('Land_Model_Name') || p.str('Space_Model_Name') || '').trim();
        if (/INVISIBLE/i.test(pfile)) continue;
        proj = p;
        break;
      }
    } catch {}
    let scale = 1;
    try {
      scale = type.num('Scale_Factor', 1) || 1;
    } catch {}
    return { type, file, inst, idle, move, attackidle, attack, proj, scale, AnimState };
  } catch (e) {
    console.warn('[explore] soldier figure failed:', e.message);
    return null;
  }
}

// Fits a loaded figure onto a ground holder: authored scale first, then
// normalized so every soldier stands ~SOLDIER_H tall with its feet at z=0.
function mountFigure(THREE, holder, fig) {
  const inst = fig.inst;
  inst.root.scale.setScalar(fig.scale || 1);
  inst.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inst.root);
  const size = box.getSize(new THREE.Vector3());
  if (size.z > 1) inst.root.scale.multiplyScalar(SOLDIER_H / size.z);
  inst.root.updateMatrixWorld(true);
  const grown = new THREE.Box3().setFromObject(inst.root);
  if (Number.isFinite(grown.min.z)) inst.root.position.z -= grown.min.z;
  const inner = new THREE.Group();
  inner.add(inst.root);
  holder.add(inner);
  holder.updateMatrixWorld(true);
  const states = {};
  if (fig.idle) states.idle = new fig.AnimState(inst, fig.idle, { loop: true });
  if (fig.move) states.move = new fig.AnimState(inst, fig.move, { loop: true });
  // Aiming idle while firing, held (not restarted); one-shot ATTACK flash as
  // fallback for models with no ATTACKIDLE (the previous behaviour).
  if (fig.attackidle) states.attackidle = new fig.AnimState(inst, fig.attackidle, { loop: true });
  if (fig.attack) states.attack = new fig.AnimState(inst, fig.attack, { loop: false });
  if (states.idle) states.idle.pose();
  return { ...fig, states, current: states.idle ? 'idle' : null, flash: false, height: SOLDIER_H };
}

// One ATTACK clip over whatever the figure is doing (avatar firing, only
// when the model has no ATTACKIDLE to hold).
function flashAttack(fig) {
  if (!fig || (fig.states && fig.states.attackidle)) return;
  const a = fig.states && fig.states.attack;
  if (!a) return;
  try {
    a.done = false;
    a.time = 0;
    fig.flash = true;
  } catch {}
}

function stepFigure(fig, dt, moving, firing) {
  if (!fig || !fig.states) return;
  dt = Math.min(0.05, Math.max(0, dt));
  if (fig.flash) {
    const a = fig.states.attack;
    if (!a) fig.flash = false;
    else {
      try {
        a.step(dt);
      } catch {}
      if (a.done) {
        fig.flash = false;
        const back = fig.states[moving && fig.states.move ? 'move' : 'idle'];
        if (back) {
          back.done = false;
          back.time = 0;
        }
      }
      return;
    }
  }
  let want = 'idle';
  if (firing && fig.states.attackidle) want = 'attackidle';
  else if (moving && fig.states.move) want = 'move';
  else if (!fig.states.idle) return;
  if (fig.current !== want) fig.current = want;
  try {
    fig.states[want].step(Math.min(0.05, Math.max(0, dt)));
  } catch {}
}

// HITO 7 POI flag: pole + glow marker + floating label.
function makePoiMarker(THREE, label, color = '#7dffb0') {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 70, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.8 })
  );
  pole.position.z = 35;
  const beacon = new THREE.Mesh(
    new THREE.IcosahedronGeometry(9, 0),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.4 })
  );
  beacon.position.z = 78;
  const tag = makeTag(THREE, label, color);
  tag.position.z = 104;
  group.add(pole, beacon, tag);
  return { group, beacon };
}

// Shared canvas label sprite (NPC names, POI flags).
// If the canvas texture path fails (corrupt cached three.js, blocked canvas),
// fall back to an untextured marker instead of killing explore.
function makeTag(THREE, text, color = '#ffffff') {
  try {
    if (typeof THREE.CanvasTexture !== 'function') throw new Error('no CanvasTexture');
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 64;
    const g = cv.getContext('2d');
    if (!g) throw new Error('no 2d context');
    g.font = '700 34px monospace';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(2,8,12,0.65)';
    g.fillRect(0, 4, 256, 56);
    g.fillStyle = color;
    g.fillText(text, 128, 45);
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(110, 28, 1);
    return sp;
  } catch (e) {
    console.warn('[explore] tag fallback for', text, '-', e.message);
    try {
      // SpriteMaterial accepts a CSS color string: no THREE.Color needed.
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 })
      );
      sp.scale.set(40, 10, 1);
      return sp;
    } catch (e2) {
      console.warn('[explore] tag skipped for', text, '-', e2.message);
      return new THREE.Group();
    }
  }
}

// HITO 4 demo cast: two locals to talk to plus pickup nodes to gather.
// Positions derive from the seed, heights from the live field.
function buildCast(THREE, scene, heightAt, queryH, seed, side) {
  const label = (text, color) => makeTag(THREE, text, color);
  const capsule = color => {
    const geo = new THREE.CapsuleGeometry(8, 24, 4, 12);
    geo.rotateX(Math.PI / 2);
    return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  };
  const spawn = { x: side / 2, y: side / 2 };
  const npcs = [
    { name: 'SORA', role: 'trader', color: 0xe8a33d, dx: 70, dy: 10, figureNames: ['Rebel_Infantry', 'Rebel_Trooper', 'Stormtrooper'] },
    { name: 'KELL', role: 'guard', color: 0x6fdc73, dx: -60, dy: 50, figureNames: ['Stormtrooper', 'Rebel_Infantry'] }
  ].map(d => {
    const x = Math.min(side, Math.max(0, spawn.x + d.dx));
    const y = Math.min(side, Math.max(0, spawn.y + d.dy));
    const holder = new THREE.Group();
    holder.position.set(x, y, heightAt(queryH, x, y));
    const mesh = capsule(d.color);
    mesh.position.z = 20;
    holder.add(mesh);
    const tag = label(`${d.name} · ${d.role}`, '#ffd98a');
    tag.position.set(x, y, holder.position.z + 20 + 52);
    scene.add(holder, tag);
    return { ...d, x, y, holder, mesh, tag, figure: null };
  });
  // Recursos repartidos por TODO el mapa (no solo alrededor del spawn):
  //determinista por semilla para que los saves sigan siendo consistentes.
  const rng = (() => {
    let s = (seed >>> 0) * 1664525 + 1013904223 >>> 0 || 1;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const PICKUP_COUNT = 70;
  const pickups = [];
  const margin = 100;
  for (let i = 0; i < PICKUP_COUNT; i++) {
    const x = margin + rng() * Math.max(1, side - margin * 2);
    const y = margin + rng() * Math.max(1, side - margin * 2);
    const r = rng();
    const item = r < 0.6 ? 'RPG_ITEM_ORE' : r < 0.9 ? 'RPG_ITEM_SCRAP' : 'RPG_ITEM_RATION';
    const mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(9, 0),
      new THREE.MeshStandardMaterial({
        color: item === 'RPG_ITEM_ORE' ? 0xc9a227 : item === 'RPG_ITEM_SCRAP' ? 0x9aa3ad : 0x7dffb0,
        roughness: 0.9,
        emissive: 0x221a08
      })
    );
    mesh.position.set(x, y, heightAt(queryH, x, y) + 6);
    scene.add(mesh);
    pickups.push({ id: `pickup-${i}`, item, n: 1, x, y, mesh, taken: false });
  }
  return { npcs, pickups };
}
const SCATTER_KINDS = { arid: [5, 2], snow: [5, 7, 3] };
// Real-model prop allowlists per biome (final layer indices; roles resolved
// against the biome's layer order, baked indices for arid/snow).
const PROP_ALLOW_ROLES = {
  forest: { tree: ['floor', 'grass'], rock: ['floor', 'grass', 'rock'], building: ['floor'], prop: ['floor', 'grass'] },
  grass: { tree: ['grass'], rock: ['grass', 'dry', 'rock'], building: ['dry'], prop: ['grass', 'dry'] },
  volcanic: { tree: ['ash'], rock: ['basalt', 'ash', 'rock'], building: ['ash'], prop: ['basalt', 'ash'] },
  swamp: { tree: ['mud', 'grass'], rock: ['mud', 'grass', 'rock'], building: ['grass'], prop: ['mud', 'grass'] },
  urban: { tree: ['dirt', 'plaza'], rock: ['dirt'], building: ['concrete', 'dirt', 'plaza'], prop: ['concrete', 'dirt', 'plaza'] }
};
const PROP_ALLOW_BAKED = {
  arid: { tree: [], rock: [5, 2, 7, 6], building: [5, 4], prop: [0, 1, 5, 6] },
  snow: { tree: [], rock: [5, 7, 6], building: [5], prop: [0, 1, 2] }
};
// Kind pick weights [tree, rock, building, prop] per biome.
const PROP_MIX = {
  arid: [0, 0.5, 0.3, 0.2],
  snow: [0, 0.6, 0.1, 0.3],
  forest: [0.65, 0.2, 0, 0.15],
  grass: [0.2, 0.5, 0, 0.3],
  volcanic: [0.05, 0.7, 0, 0.25],
  swamp: [0.5, 0.2, 0, 0.3],
  urban: [0.15, 0.05, 0.6, 0.2]
};

/** Field generation off the main thread, sync fallback included. */
async function ensureField(seed, n, biome) {
  if (typeof Worker !== 'undefined') {
    try {
      const worker = new Worker(new URL('./planet-worker.js', import.meta.url), { type: 'module' });
      const field = await new Promise((resolve, reject) => {
        worker.onmessage = e => {
          worker.terminate();
          if (e.data && e.data.ok) resolve(e.data);
          else reject(new Error((e.data && e.data.reason) || 'worker failed'));
        };
        worker.onerror = () => {
          try {
            worker.terminate();
          } catch {}
          reject(new Error('worker error'));
        };
        worker.postMessage({ seed, n, biome });
      });
      return field;
    } catch {
      // Fall through to synchronous generation below.
    }
  }
  const { generateField } = await import('./gen.js');
  return generateField(seed, n, biome);
}

/**
 * Builds the ONE material every chunk mesh shares, through the untouched
 * buildTerrain(): a tiny proxy terrain carries every used layer so the
 * engine bakes identical uniforms/textures/slots, then its throwaway
 * geometry (and ground apron) is disposed. DDS files decode exactly once.
 * NOTE: a modded TerrainRenderBump (per-layer effect passes) has no single
 * material; the first pass mesh is used best-effort in that case.
 */
async function buildSharedMaterial(buildTerrain, resetLighting, field) {
  const k = field.layers.length;
  const size = Math.max(2, Math.ceil(Math.sqrt(k)));
  const layerIndex = new Uint8Array(size * size);
  for (let i = 0; i < layerIndex.length; i++) layerIndex[i] = i % k;
  const proxy = {
    size,
    width: size,
    depth: size,
    heights: new Float32Array(size * size),
    layerIndex,
    shade: new Uint8Array(size * size).fill(254),
    layers: field.layers,
    water: { mode: 0, level: -9999 },
    clouds: field.clouds
  };
  resetLighting();
  const ref = await buildTerrain(proxy);
  const mesh = ref.isMesh ? ref : ref.children.find(c => c.isMesh);
  if (!mesh || !mesh.material) throw new Error('shared material: engine returned no ground mesh');
  const out = { material: mesh.material, slot: proxy.paint.slot };
  ref.traverse(o => {
    if (o.geometry) o.geometry.dispose();
  });
  return out;
}

function meshFromArrays(THREE, arrays) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(arrays.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(arrays.nor, 3));
  geo.setAttribute('layers', new THREE.BufferAttribute(arrays.lay, 4));
  geo.setAttribute('corner', new THREE.BufferAttribute(arrays.cor, 2));
  geo.setAttribute('shade', new THREE.BufferAttribute(arrays.sh, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds and runs the explore scene inside `container`.
 * @returns {{terrain: object, dispose: () => void}} live handles.
 */
export async function createExploreWorld({ seed = 1, biome = 'arid', n = 96, container = document.body } = {}) {
  const THREE = await import('three');
  // Integrity check: report WHICH three.js got loaded when the namespace is
  // incomplete (stale/corrupt cache), instead of a cryptic "... is not a
  // constructor" deep in the boot sequence.
  {
    const need = ['Color', 'CanvasTexture', 'CapsuleGeometry', 'BoxGeometry', 'Sprite', 'SpriteMaterial', 'Group', 'Mesh'];
    const missing = need.filter(k => typeof THREE[k] !== 'function');
    if (missing.length) {
      let via = 'unknown';
      try {
        via = import.meta.resolve ? import.meta.resolve('three') : 'import.meta.resolve unavailable';
      } catch (e) {
        via = `resolve failed: ${e.message}`;
      }
      throw new Error(`three.js incomplete (missing ${missing.join(', ')}) loaded from ${via} — hard-reload (Ctrl+Shift+R) or clear site data`);
    }
  }
  const { makePlanetTerrain, CELL, BIOMES, SCATTER_ROLES } = await import('./gen.js');
  const { stepPlane } = await import('./move.js');
  if (CELL !== GEN_CELL) throw new Error('gen/terrain CELL mismatch');
  const { buildTerrain, buildWater, heightAt } = await import('../../game/terrain.js');
  const { surfaceAt, SURFACES } = await import('../../game/landsurface.js');
  const { lighting } = await import('../../model.js');
  const { shadowSize } = await import('../../gfx.js');
  const { createPlayer, gainXp, damage, heal, spendEnergy, restoreEnergy, addCredits, spendCredits, summarize, xpForLevel, MAX_LEVEL } =
    await import('../rpg-core/player.js');
  const { registerDemoGoods, createInventory, add, remove, count, list: invList } = await import('../rpg-core/inventory.js');
  const { createReputations, adjust, standingLabel, scoreOf } = await import('../rpg-core/reputation.js');
  const { createDeeds } = await import('../rpg-core/properties.js');
  const { saveRpg, loadRpg, migrateRpgSave } = await import('../rpg-core/persist.js');
  const { registerEconomyGoods, basePrice } = await import('../economy/goods.js');
  const { unitPrice, marketBuy, marketSell, stockOf } = await import('../economy/market.js');
  const { createSim, tickSim, summarizeSim, restoreSim, clearRaiders } = await import('../economy/simulation.js');
  const { buildTravelState, travelWorld } = await import('../rpg-core/travel.js');
  const { generateOffers, lockedOffers } = await import('../missions/gen.js');
  const { buildBattleUrl, readOutcome, consumeOutcome } = await import('../missions/battle-link.js');
  const {
    createBoard,
    acceptOffered,
    abandon: abandonMission,
    grantReward,
    noteVisit,
    noteCourier,
    noteTrade,
    notePickup,
    readyToTurnIn,
    completeMission
  } = await import('../missions/tracker.js');
  registerDemoGoods();
  registerEconomyGoods();

  const chunked = n > MAX_SIZE;
  const side = (n - 1) * CELL;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const BG = { snow: 0x9db8cc, forest: 0x9fbf8e, grass: 0xa9c48e, volcanic: 0x8a6a5a, swamp: 0x7fa073, urban: 0x9aa0a8, arid: 0xd8b98a };
  scene.background = new THREE.Color(BG[biome] ?? 0xd8b98a);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(side * 0.3, side * 0.2, side * 0.6);
  scene.add(sun);

  // Biome reference: baked tables (arid/snow) or real map data resolved from
  // a planet of that terrain (layers, water, sky, props). Needs game data;
  // without it the baked arid look remains and the sky falls back to color.
  const { db, loadGameData } = await import('../../gamedata.js');
  dbReady ||= loadGameData(() => {});
  await dbReady;
  const { getBiomeReference, resolveWater } = await import('./biomeref.js');
  const { loadModel } = await import('../../model.js');
  let biomeRef = null;
  try {
    biomeRef = await getBiomeReference(db, biome, BIOMES[biome], REFERENCE_MAPS[biome]);
  } catch (e) {
    console.warn('[explore] biome reference:', e.message);
  }
  if ((!biomeRef || !biomeRef.layers) && !BIOMES[biome].layers) {
    // Runtime biome with no resolvable map (offline or unknown terrain):
    // stay walkable on the baked arid tables instead of crashing the build.
    console.warn('[explore] biome ref: no map for', biome, '— falling back to arid tables');
    biomeRef = { layers: BIOMES.arid.layers, water: BIOMES.arid.water, clouds: BIOMES.arid.clouds, roles: null, map: null, mapFile: 'arid-fallback', props: [], source: 'arid-fallback' };
  }
  if (biomeRef)
    console.info('[explore] biome ref:', biome, biomeRef.source, biomeRef.mapFile, `layers=${biomeRef.layers.length}`, `props=${biomeRef.props.length}`);

  // Reference skydome + authored light rig (falls back to bg color offline).
  let skyState = null;
  try {
    skyState = await buildReferenceSky(THREE, biome, biomeRef);
  } catch (e) {
    console.warn('explore sky:', e.message);
  }
  // Authored skydome replaces the flat fallback color: with autoClear
  // off, three.js still paints scene.background over the sky pass.
  renderer.autoClear = false;
  if (skyState && skyState.sky) scene.background = null;

  // Height/surface facades: the global field (or single mesh terrain)
  // plugged into the engine queries, which only read documented fields.
  // Role codes of runtime biomes already index the resolved layers in role
  // order, so no layerIndex rewrite is needed: just swap the tables.
  const applyBiomeRef = f => {
    if (!biomeRef || !biomeRef.layers) return;
    f.layers = biomeRef.layers;
    f.water = resolveWater(biomeRef.water, biomeRef.refHeights || [], f.heights);
    if (biomeRef.clouds) f.clouds = biomeRef.clouds;
  };
  // Numeric scatter/allow lists for a field (roles -> indices).
  const kindsFor = f => {
    if (f.roles) {
      const want = (SCATTER_ROLES[biome] || []).map(r => (f.roles || []).indexOf(r)).filter(i => i >= 0);
      if (want.length) return want;
    }
    return SCATTER_KINDS[biome] || [5];
  };
  const allowFor = f => {
    const spec = PROP_ALLOW_ROLES[biome];
    if (f.roles && spec) {
      const out = {};
      for (const k of ['tree', 'rock', 'building', 'prop']) out[k] = (spec[k] || []).map(r => f.roles.indexOf(r)).filter(i => i >= 0);
      return out;
    }
    return PROP_ALLOW_BAKED[biome] || PROP_ALLOW_BAKED.arid;
  };
  // Mount real-model props into a group (geometries/materials are engine
  // caches shared across chunks: eviction only removes the group).
  const mountProps = (group, spots) => {
    for (const p of spots) {
      loadModel(p.file)
        .then(inst => {
          if (!inst || dead || !group.parent) return;
          inst.root.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(inst.root);
          if (Number.isFinite(box.min.z)) inst.root.position.z -= box.min.z;
          const holder = new THREE.Group();
          holder.add(inst.root);
          holder.scale.setScalar(p.scale);
          holder.position.set(p.x, p.y, p.z);
          holder.rotation.z = p.rot;
          holder.updateMatrixWorld(true);
          group.add(holder);
        })
        .catch(() => {});
    }
  };
  let queryH,
    queryS,
    terrain,
    streamStats = null;
  let disposeStream = () => {};
  let groundMesh = null; // single-mesh path: drift its baked clouds each frame
  let sharedMat = null; // chunked path: same, via the shared material
  const driftOf = t => (t.clouds && t.clouds.drift) || [0, 0, 0];

  if (!chunked) {
    const t = makePlanetTerrain(seed, { n, biome });
    applyBiomeRef(t);
    terrain = t;
    const ground = await buildTerrain(t);
    groundMesh = ground;
    scene.add(ground);
    if (t.water && t.water.on) scene.add(await buildWater(t));
    queryH = t;
    queryS = t;
    // Real-model props across the whole small map (one static group).
    const propCands = (biomeRef && biomeRef.props) || [];
    if (propCands.length) {
      const allow = allowFor(t),
        spots = [];
      const gridN = Math.ceil(Math.max(1, n - 2) / CHUNK_CELLS);
      for (let cx = 0; cx < gridN; cx++)
        for (let cy = 0; cy < gridN; cy++)
          spots.push(...scatterProps(t, t.roles, propCands, allow, cx, cy, seed, { budget: PROP_BUDGET, slopeMax: 30, mix: PROP_MIX[biome] || PROP_MIX.arid }));
      if (spots.length) {
        const pg = new THREE.Group();
        scene.add(pg);
        mountProps(pg, spots);
        const prevDispose = disposeStream;
        disposeStream = () => {
          scene.remove(pg);
          prevDispose();
        };
      }
    }
  } else {
    const { resetLighting } = await import('../../model.js');
    const field = await ensureField(seed, n, biome);
    applyBiomeRef(field);
    terrain = field;
    const facadeH = { size: field.size, heights: field.heights };
    const facadeS = { size: field.size, layers: field.layers, layerIndex: field.layerIndex, water: field.water };
    queryH = facadeH;
    queryS = facadeS;

    const { material, slot } = await buildSharedMaterial(buildTerrain, resetLighting, field);
    sharedMat = material;
    const gridChunks = Math.floor((n - 2) / CHUNK_CELLS) + 1;
    const loaded = new Map(); // key -> {root, lod, placements}
    let queue = [];
    let queueAt = { cx: -1, cy: -1 };
    const scatterGeoms = buildRockVariants(THREE, seed);
    const scatterMat = new THREE.MeshStandardMaterial({ color: biome === 'snow' ? 0xcfd8e3 : biome === 'volcanic' ? 0x6a5a52 : 0xb09372, roughness: 1 });
    // Rock scatter kinds: baked indices for arid/snow, role indices otherwise.
    const scatterKinds = kindsFor(field);
    // Real-model props for this field: numeric allowlists per kind.
    const propAllow = allowFor(field);
    const propCands = (biomeRef && biomeRef.props) || [];
    const propGroups = new Map(); // chunk key -> Group (models shared, just removed on evict)

    const disposeEntry = entry => {
      scene.remove(entry.root);
      entry.root.traverse(o => {
        if (o.isMesh && o.geometry && !scatterGeoms.includes(o.geometry)) o.geometry.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
    };

    const buildOne = spec => {
      const sliced = sliceField(field, spec.cx, spec.cy, spec.lod);
      if (!sliced) return;
      const arrays = chunkArrays(sliced, slot);
      const root = new THREE.Group();
      root.add(new THREE.Mesh(meshFromArrays(THREE, arrays), material));
      const placements = scatterChunk(field, spec.cx, spec.cy, seed, { budget: SCATTER_BUDGET, kinds: scatterKinds });
      if (placements.length) root.add(buildScatterMesh(THREE, placements, scatterGeoms, scatterMat));
      scene.add(root);
      loaded.set(keyOf(spec.cx, spec.cy, spec.lod), { root, lod: spec.lod, placements: placements.length });
      // Real-model props (trees, rocks, buildings) on the close LOD only.
      if (spec.lod === 0 && propCands.length) {
        const spots = scatterProps(field, field.roles, propCands, propAllow, spec.cx, spec.cy, seed, { budget: PROP_BUDGET, slopeMax: 30, mix: PROP_MIX[biome] || PROP_MIX.arid });
        if (spots.length) {
          const pg = new THREE.Group();
          scene.add(pg);
          mountProps(pg, spots);
          propGroups.set(keyOf(spec.cx, spec.cy, spec.lod), pg);
        }
      }
    };

    streamStats = { loaded, gridChunks, buildOne };
    disposeStream = () => {
      for (const [, entry] of loaded) disposeEntry(entry);
      loaded.clear();
      queue = [];
      for (const [, pg] of propGroups) scene.remove(pg);
      propGroups.clear();
      for (const g of scatterGeoms) g.dispose();
      scatterMat.dispose();
      material.dispose();
    };
    // pruneCache lives in chunks.js; eviction disposal helper for the tick:
    streamStats.evict = wanted => {
      for (const [key, entry] of pruneCache(loaded, wanted)) {
        disposeEntry(entry);
        const pg = propGroups.get(key);
        if (pg) {
          scene.remove(pg);
          propGroups.delete(key);
        }
      }
    };
  }

  // Avatar: capsule placeholder until the authored soldier figure loads
  // (same ALO infantry + ALA clips the land battles use). The capsule stays
  // as fallback when no game data is mounted.
  // NOTE: this engine is Z-up (height lives in position.z), while
  // THREE.CapsuleGeometry grows along Y, so the geometry is baked onto Z.
  const avatarGeo = new THREE.CapsuleGeometry(8, 24, 4, 12);
  avatarGeo.rotateX(Math.PI / 2);
  const FACTION_TINTS = { Empire: 0x4f8fd0, Rebel: 0xe0352b, Underworld: 0xffb13d, Settlers: 0x6fdc73, CorporateSector: 0x9db8c7, Hapes: 0xb98cff, Chiss: 0x2bd9c7, Mandalorian: 0x8a9a5b, Independent: 0x6fdc73, Hutt: 0xc98a2b, Pyke: 0x7dd7ff, BlackSun: 0x111111, CrimsonDawn: 0xff2b2b, Crymorah: 0x6a7cff, SonTuul: 0xd8b24a, Partisans: 0xff7a1a };
  const avatarHolder = new THREE.Group();
  const avatar = new THREE.Mesh(avatarGeo, new THREE.MeshStandardMaterial({ color: 0x4fd2ff, roughness: 0.6 }));
  avatar.position.z = 20;
  avatarHolder.add(avatar);
  scene.add(avatarHolder);
  // NOTE: declared up here (not with the frame loop below): the figure
  // upgrades below read it synchronously on their first pass, before the
  // later declaration would have run (TDZ ReferenceError = NPCs stuck).
  let dead = false;
  let avatarFigure = null;
  const upgradeAvatar = async () => {
    // Empire pilots get a stormtrooper, everyone else a rebel soldier.
    const imperial = flags.faction === 'Empire';
    const fig = await soldierFigure(imperial ? ['Stormtrooper', 'Rebel_Infantry'] : ['Rebel_Infantry', 'Rebel_Trooper', 'Stormtrooper'], flags.faction);
    if (!fig || dead || avatarFigure) return;
    avatar.visible = false;
    avatarFigure = mountFigure(THREE, avatarHolder, fig);
    avatarHolder.updateMatrixWorld(true);
    setupGun(avatarFigure).catch(() => {});
  };
  const upgradeNpcs = async () => {
    for (const npc of cast.npcs) {
      if (dead || npc.figure) continue;
      const fig = await soldierFigure(npc.figureNames || ['Rebel_Infantry', 'Stormtrooper'], flags.faction);
      if (!fig || dead || npc.figure) continue;
      npc.mesh.visible = false;
      npc.figure = mountFigure(THREE, npc.holder, fig);
      npc.tag.position.set(npc.x, npc.y, npc.holder.position.z + SOLDIER_H + 14);
      npc.holder.updateMatrixWorld(true);
    }
  };
  // Galaxy-mode pilots wear their faction tint (set on restore below).

  const camera = new THREE.PerspectiveCamera(70, 1, 1, side * 6 + 4000);
  camera.up.set(0, 0, 1); // Z-up world: keeps the horizon level
  const onResize = () => {
    const w = container.clientWidth || innerWidth,
      h = container.clientHeight || innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', onResize);
  onResize();

  const spawn = { x: side / 2, y: side / 2 };
  const pos = { x: spawn.x, y: spawn.y, z: heightAt(queryH, spawn.x, spawn.y) };

  // HITO 4 RPG state: restored from the explore slot when it matches.
  const player = createPlayer({});
  const bag = createInventory();
  const reps = createReputations();
  const deeds = createDeeds();
  const flags = {};
  const cast = buildCast(THREE, scene, heightAt, queryH, seed, side);
  // HITO 5 living market: SORA's Post is a real station in the sim, so its
  // prices move with production, trade and the player's own deals.
  let sim = createSim(seed);
  const postMarket = () => sim.stations.find(s => s.id === 'post').market;
  const SIM_DAY_SECONDS = 20;
  let simClock = 0;
  // HITO 7 mission board: offers are generated, never stored; accepted and
  // finished missions persist below.
  const board = createBoard();
  let shownOffers = [];
  const poiMarks = new Map(); // missionId -> { group, spinners }
  const warNow = () => {
    try {
      const raw = globalThis.localStorage?.getItem('swr-galaxy-save:auto');
      if (!raw) return false;
      const g = JSON.parse(raw);
      return g && typeof g === 'object' && Object.values(g.relations || {}).some(r => r === 1);
    } catch {
      return false;
    }
  };
  const poiRoots = new THREE.Group();
  scene.add(poiRoots);
  const poiSpinners = [];
  /** Flag markers for visit/courier objectives (removed on completion). */
  const spawnPoiMarks = m => {
    clearPoiMarks(m.id);
    const spots =
      m.objective.type === 'visit' || m.objective.type === 'assault' || m.objective.type === 'bounty'
        ? m.objective.spots
        : m.objective.type === 'courier'
          ? [m.objective]
          : [];
    const group = new THREE.Group();
    for (const s of spots) {
      if ((m.objective.type === 'visit' || m.objective.type === 'assault' || m.objective.type === 'bounty') && s.done) continue;
      if (m.objective.type === 'courier' && s.pickedUp) continue;
      const { group: flag, beacon } = makePoiMarker(THREE, s.label || m.title);
      flag.position.set(s.x, s.y, heightAt(queryH, s.x, s.y));
      group.add(flag);
      poiSpinners.push(beacon);
    }
    group.userData.missionId = m.id;
    poiRoots.add(group);
    poiMarks.set(m.id, group);
  };
  const clearPoiMarks = id => {
    const g = poiMarks.get(id);
    if (!g) return;
    poiRoots.remove(g);
    poiMarks.delete(id);
    for (let i = poiSpinners.length - 1; i >= 0; i--) {
      let p = poiSpinners[i];
      while (p && p !== g) p = p.parent;
      if (p === g) poiSpinners.splice(i, 1);
    }
  };

  const persistNow = () =>
    saveRpg('explore', {
      seed,
      biome,
      player: summarize(player),
      inventory: { items: { ...bag.items } },
      reputations: { ...reps },
      properties: deeds.map(d => ({ ...d })),
      collected: cast.pickups.filter(p => p.taken).map(p => p.id),
      flags: { ...flags },
      sim: summarizeSim(sim),
      missions: { active: board.active.map(m => ({ ...m })), done: board.done.slice(-20).map(m => ({ ...m })) }
    });
  const restoreSave = () => {
    const r = loadRpg('explore');
    if (!r.ok) return false;
    // FASE 5: migrar v1 en memoria (Settlers→Independent, sin facción→seguro).
    // No se sobrescribe el slot aquí; persistNow() guardará v2 en el próximo cambio.
    let st = r.state;
    if (st.version === 1 || !st.flags?.faction) {
      try {
        st = migrateRpgSave(st) || st;
      } catch {
        /* sin migración: se usa tal cual */
      }
    }
    if (st.seed !== seed || st.biome !== biome) return false;
    Object.assign(player, st.player);
    bag.items = { ...(st.inventory?.items || {}) };
    Object.assign(reps, st.reputations || {});
    Object.assign(flags, st.flags || {});
    if (st.sim) sim = restoreSim(st.sim);
    for (const m of st.missions?.active || []) if (m.status === 'active') board.active.push({ ...m });
    for (const m of st.missions?.done || []) board.done.push({ ...m });
    const gone = new Set(st.collected || []);
    for (const p of cast.pickups) {
      if (!gone.has(p.id)) continue;
      p.taken = true;
      scene.remove(p.mesh);
    }
    for (const m of board.active) spawnPoiMarks(m);
    return true;
  };
  const restored = restoreSave();
  if (flags.faction && FACTION_TINTS[flags.faction]) avatar.material.color.setHex(FACTION_TINTS[flags.faction]);
  // Authored figures load after the first frame so the world appears fast;
  // the capsules they replace stay as fallback when no game data is mounted.
  upgradeAvatar();
  upgradeNpcs();

  let vy = 0; // vertical velocity
  let yaw = Math.PI / 4,
    pitch = 0.32;
  let face = yaw, // body facing (turns toward the move, snaps to yaw aiming)
    aimK = 0; // 0 hip .. 1 aiming: shortens the camera boom
  const keys = new Set();
  const onKey = (down, e) => {
    if (e.code === 'Space') e.preventDefault();
    down ? keys.add(e.code) : keys.delete(e.code);
  };
  const kd = e => {
    onKey(true, e);
    if (e.repeat) return;
    if (e.code === 'Escape') {
      if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
      else if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
      else if (typeof journalOpen !== 'undefined' && journalOpen) closeJournal();
      else if (invOpen) closeInv();
      else if (talkingTo) closeDialog();
      else openMenu();
    } else if (e.code === 'KeyI' && !e.repeat) {
      if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
      if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
      if (typeof journalOpen !== 'undefined' && journalOpen) closeJournal();
      if (talkingTo) closeDialog();
      if (invOpen) closeInv();
      else openInv();
    } else if ((e.code === 'KeyJ' || e.code === 'KeyQ') && !e.repeat) {
      if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
      if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
      if (invOpen) closeInv();
      if (talkingTo) closeDialog();
      if (typeof journalOpen !== 'undefined' && journalOpen) closeJournal();
      else openJournal();
    }
  };
  const ku = e => onKey(false, e);
  // Limpia teclas atascadas (p. ej. soltar WASD fuera de la ventana o
  // abrir un diálogo con W pulsada dejaba al avatar andando solo).
  const clearKeys = () => keys.clear();
  const onBlur = () => clearKeys();
  const onVis = () => {
    if (document.hidden) clearKeys();
  };
  addEventListener('keydown', kd);
  addEventListener('keyup', ku);
  addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVis);
  const onMouse = e => {
    if (document.pointerLockElement !== renderer.domElement) return;
    yaw -= e.movementX * 0.0032; // hangar foot look
    pitch = Math.min(1, Math.max(-0.7, pitch + e.movementY * 0.0028));
  };
  addEventListener('mousemove', onMouse);
  const onClick = () => {
    if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock();
  };
  renderer.domElement.addEventListener('click', onClick);

  // Hangar disembark gun (spaceshooter.js footFire): the soldier's own
  // projectile colour (Projectile_Laser_Color, default blaster red), a plain
  // additive cylinder P*1.1 long and P*0.05 across, travelling at P*FOOT_BOLT
  // to the camera-ray hit. No engine particles in this preview: the bolt
  // fades on impact instead of bursting.
  const FOOT_BOLT = 70; // spaceshooter.js FOOT.bolt: bolt speed per unit of height
  const SHOT = { cool: 0.22, range: 1400 }; // FOOT.every cadence; open-field reach
  const bolts = [];
  let lastShot = -9;
  let mouseDown = false;
  let sfxAudio = null;
  // Arm a mounted figure with its gun: bolt colour + fire sound.
  const setupGun = async f => {
    if (!f || f.gun) return;
    let col = [1, 90 / 255, 70 / 255];
    if (f.proj) {
      try {
        const c = f.proj.vec('Projectile_Laser_Color', [255, 90, 70, 255]);
        if (c && c.length >= 3) col = [c[0] / 255, c[1] / 255, c[2] / 255];
      } catch {}
    }
    // Real fire sound: the SFX event of the soldier type (its weapon's when
    // it lists several), as weaponswap.js fireSound() resolves it.
    let fireSfx = '';
    try {
      const multi = f.type.list('Projectile_Types').length > 1;
      fireSfx = ((multi && f.proj && f.proj.str('SFXEvent_Fire')) || f.type.str('SFXEvent_Fire') || '').trim();
    } catch {}
    try {
      const { Audio } = await import('../../audio.js');
      sfxAudio ||= new Audio();
    } catch {}
    f.gun = { col, fireSfx };
  };
  const _dir = new THREE.Vector3(),
    _muz = new THREE.Vector3(),
    _up = new THREE.Vector3(0, 1, 0);
  // Tiny synthesized pew (no audio assets): short descending zap.
  let pewCtx = null;
  const pew = () => {
    try {
      pewCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (pewCtx.state === 'suspended') pewCtx.resume();
      const t = pewCtx.currentTime,
        o = pewCtx.createOscillator(),
        g = pewCtx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1800, t);
      o.frequency.exponentialRampToValueAtTime(220, t + 0.12);
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(g).connect(pewCtx.destination);
      o.start(t);
      o.stop(t + 0.13);
    } catch {}
  };
  // Walker.muzzleWorld equivalent (hangar.js): the MUZZLE bone, else a point
  // in holder space ( centred, a third of the height ahead, gun height).
  const muzzleOf = (fig, holder, out) => {
    try {
      const bone = fig.inst.bones.find(b => /^MUZZLE/i.test(b.name));
      if (bone) return bone.getWorldPosition(out);
    } catch {}
    return out.set(0, -fig.height * 0.3, fig.height * 0.62).applyMatrix4(holder.matrixWorld);
  };
  const shoot = () => {
    const now = performance.now() / 1000;
    if (now - lastShot < SHOT.cool) return;
    const g = avatarFigure && avatarFigure.gun;
    if (!g) return; // still arming: skip, no placeholder
    lastShot = now;
    avatarHolder.updateMatrixWorld(true);
    const from = muzzleOf(avatarFigure, avatarHolder, _muz);
    // Converge onto where the camera ray actually hits (terrain march, else
    // max range): bolts fly straight to the aimed point.
    camera.getWorldDirection(_dir);
    let hx = camera.position.x + _dir.x * SHOT.range,
      hy = camera.position.y + _dir.y * SHOT.range,
      hz = camera.position.z + _dir.z * SHOT.range;
    for (let t = 0; t <= SHOT.range; t += 10) {
      const px = camera.position.x + _dir.x * t,
        py = camera.position.y + _dir.y * t,
        pz = camera.position.z + _dir.z * t;
      if (pz <= heightAt(queryH, px, py) + 1) {
        hx = px;
        hy = py;
        hz = pz;
        break;
      }
    }
    _dir.set(hx - from.x, hy - from.y, hz - from.z);
    if (_dir.lengthSq() < 1e-6) _dir.set(Math.cos(yaw), Math.sin(yaw), 0);
    _dir.normalize();
    const dist = Math.hypot(hx - from.x, hy - from.y, hz - from.z) || 1,
      P = avatarFigure.height,
      len = P * 1.1,
      r = P * 0.05;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, len, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(g.col[0], g.col[1], g.col[2]), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })
    );
    mesh.position.copy(from);
    mesh.quaternion.setFromUnitVectors(_up, _dir);
    scene.add(mesh);
    bolts.push({ mesh, dir: _dir.clone(), left: dist, speed: P * FOOT_BOLT, fade: 0 });
    flashAttack(avatarFigure);
    // Real blaster SFX through the audio engine (flat, no listener wiring in
    // this preview); synth pew only when the type names no event.
    let heard = false;
    try {
      if (sfxAudio && g.fireSfx) {
        sfxAudio.unlock();
        heard = sfxAudio.play(g.fireSfx);
      }
    } catch {}
    if (!heard) pew();
  };
  const onDown = e => {
    if (e.button !== 0 || e.target !== renderer.domElement) return;
    mouseDown = true;
  };
  const onUp = e => {
    if (e.button === 0) mouseDown = false;
  };
  addEventListener('mousedown', onDown);
  addEventListener('mouseup', onUp);
  const stepBolts = dt => {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      if (b.fade > 0) {
        b.fade -= dt;
        if (b.fade <= 0) {
          scene.remove(b.mesh);
          b.mesh.geometry.dispose();
          b.mesh.material.dispose();
          bolts.splice(i, 1);
        } else b.mesh.material.opacity = Math.max(0, b.fade / 0.18);
        continue;
      }
      const step = Math.min(b.left, b.speed * dt);
      b.mesh.position.addScaledVector(b.dir, step);
      b.left -= step;
      if (b.left <= 1e-3) b.fade = 0.18;
    }
  };

  // Scoped overlay root: every RPG panel inherits the visual spec.
  // (Defined before any overlay so nothing hits the TDZ.)
  const rpgHud = document.createElement('div');
  rpgHud.id = 'rpgHud';
  container.appendChild(rpgHud);

  const hud = document.createElement('div');
  hud.style.cssText =
    'position:fixed;left:12px;top:12px;z-index:10;background:#020608cc;color:#d7f3ff;font:12px/1.6 monospace;padding:10px 12px;border-radius:8px;border:1px solid #4fd2ff33';
  hud.innerHTML = `<b>◆ explore</b> seed=${seed} biome=${biome} n=${n}${chunked ? ' (streamed)' : ''}${skyState && skyState.sky ? ` sky=${skyState.name} (${skyState.meshes})` : ` sky=fallback (${(skyState && skyState.reason) || 'failed'})`}<br><span></span><br><span class="stream"></span><span class="hint">click to look · WASD move · Shift run · Space jump</span>`;
  container.appendChild(hud);
  const hudLine = hud.querySelector('span');
  const hudStream = hud.querySelector('.stream');
  hud.querySelector('.hint').textContent =
    'click to look · click to shoot · WASD move · Shift run · Space jump · hold E interact · hold R ration · I inventory · J contracts · Esc menu';

  // Crosshair like Battlefront ground mode (shooter.js drawReticle, default
  // white cross + centre dot): fixed spread here, shown only while aiming
  // (pointer locked, no panel open). Bolts converge onto its ray.
  const cross = document.createElement('div');
  cross.id = 'swr-cross';
  cross.style.cssText = 'position:fixed;left:50%;top:50%;z-index:14;pointer-events:none;display:none;transform:translate(-50%,-50%)';
  {
    const parts = [];
    const f = v => v.toFixed(2);
    const line = (x1, y1, x2, y2) => parts.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`);
    line(3, 0, 9, 0);
    line(-3, 0, -9, 0);
    line(0, 3, 0, 9);
    line(0, -3, 0, -9);
    const shapes = parts.join('');
    cross.innerHTML =
      `<svg width="30" height="30" viewBox="-15 -15 30 30" fill="none" style="display:block">` +
      `<g stroke="rgba(0,0,0,.55)" stroke-width="4">${shapes}</g>` +
      `<g stroke="#ffffff" stroke-width="2">${shapes}</g>` +
      `<circle r="2.1" fill="rgba(0,0,0,.55)"/><circle r="1.1" fill="#ffffff"/></svg>`;
  }
  container.appendChild(cross);

  // Bottom-right vitals: always-visible HP/EN/XP, same look as the inventory.
  const vitals = document.createElement('div');
  vitals.id = 'rpgVitals';
  vitals.className = 'rpg-panel';
  vitals.innerHTML =
    `<div class="rpg-row"><span class="rpg-kicker">HP</span><span class="rpg-kicker" data-v="hpnum"></span></div><div class="rpg-bar hp"><i data-v="hp"></i></div>` +
    `<div class="rpg-row"><span class="rpg-kicker">EN</span><span class="rpg-kicker" data-v="ennum"></span></div><div class="rpg-bar en"><i data-v="en"></i></div>` +
    `<div class="rpg-bar xp" style="height:6px"><i data-v="xp"></i></div>`;
  rpgHud.appendChild(vitals);
  const vit = Object.fromEntries([...vitals.querySelectorAll('[data-v]')].map(e => [e.dataset.v, e]));

  // Hold-to-confirm ring (AC/FF style): keep the key down, the circle
  // closes, the action fires. Anchored above the avatar in world space.
  const RING_C = 2 * Math.PI * 30;
  const ring = document.createElement('div');
  ring.id = 'swr-hold';
  ring.style.cssText = 'position:fixed;left:0;top:0;transform:translate(-50%,-50%);z-index:15;pointer-events:none;display:none';
  ring.innerHTML =
    `<svg width="84" height="84" viewBox="0 0 84 84">` +
    `<circle cx="42" cy="42" r="30" fill="rgba(2,8,12,0.55)" stroke="#4fd2ff33" stroke-width="6"/>` +
    `<circle data-ring="bar" cx="42" cy="42" r="30" fill="none" stroke="#f0d64a" stroke-width="6" stroke-linecap="round" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}" transform="rotate(-90 42 42)"/>` +
    `<text data-ring="key" x="42" y="52" text-anchor="middle" font-family="monospace" font-weight="bold" font-size="26" fill="#fdf8d4">E</text>` +
    `</svg>` +
    `<div class="rpg-hold-label" data-ring="label">E</div>`;
  container.appendChild(ring);
  const ringBar = ring.querySelector('[data-ring="bar"]');
  const ringKey = ring.querySelector('[data-ring="key"]');
  const ringLabel = ring.querySelector('[data-ring="label"]');
  const ringPos = new THREE.Vector3();
  let holdKey = null;
  let holdT = 0;
  let holdArmed = true;

  // HITO 4 interaction: nearest NPC/pickup in reach, hold E to act.
  // World feedback goes to the toast; the debug readout stays clean.
  const toastEl = document.createElement('div');
  toastEl.id = 'rpgToast';
  toastEl.className = 'rpg-panel';
  toastEl.setAttribute('hidden', '');
  rpgHud.appendChild(toastEl);
  let toastTimer = 0;
  const toast = html => {
    toastEl.innerHTML = html;
    toastEl.removeAttribute('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.setAttribute('hidden', ''), 2600);
  };
  const say = m => toast(`<span>${m}</span>`);
  const dialog = document.createElement('div');
  dialog.id = 'rpgDialog';
  dialog.className = 'rpg-panel';
  dialog.setAttribute('hidden', '');
  rpgHud.appendChild(dialog);
  let talkingTo = null;
  let invOpen = false;
  let journalOpen = false;

  // Inventory panel (top right, toggled with I): full character sheet.
  const invEl = document.createElement('div');
  invEl.id = 'rpgInv';
  invEl.className = 'rpg-panel';
  invEl.setAttribute('hidden', '');
  rpgHud.appendChild(invEl);
  const bar = (cls, frac) => `<div class="rpg-bar ${cls}"><i style="width:${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%"></i></div>`;
  const renderInv = () => {
    const contractProgress = m => {
      const o = m.objective;
      if (!o) return '';
      if (o.type === 'deliver') return o.qty + 'x — turn in to ' + o.to;
      if (o.type === 'courier') return o.pickedUp ? 'return to ' + o.to : 'find the cache';
      if (o.type === 'visit') return o.spots.filter(x => x.done).length + '/' + o.spots.length + ' waypoints';
      if (o.type === 'profit') return (o.earned || 0) + '/' + o.amount + 'c traded';
      return '';
    };
    const s = summarize(player);
    const goods = invList(bag);
    invEl.innerHTML =
      `<div class="rpg-head"><h2>${s.name}</h2><span class="rpg-kicker">level ${s.level}${flags.faction ? ` · ${flags.faction}` : ''}${flags.profession ? ` ${flags.profession}` : ''}</span><button class="rpg-close" data-a="close">×</button></div>` +
      `<div><div class="rpg-row"><span class="rpg-kicker">HP ${s.health}/${s.maxHealth}</span></div>${bar('hp', s.health / s.maxHealth)}</div>` +
      `<div><div class="rpg-row"><span class="rpg-kicker">EN ${Math.round(s.energy)}/${s.maxEnergy}</span></div>${bar('en', s.energy / s.maxEnergy)}</div>` +
      `<div><div class="rpg-row"><span class="rpg-kicker">XP ${s.xp}/${s.xpNext ?? '—'}</span></div>${bar('xp', s.xpNext ? s.xp / s.xpNext : 1)}</div>` +
      `<div class="rpg-row"><span>Credits</span><b>${s.credits}</b></div>` +
      `<div class="rpg-row"><span>Settlers</span><span>${standingLabel(scoreOf(reps, SETTLERS))} (${scoreOf(reps, SETTLERS)})</span></div>` +
      `<div class="rpg-section">Inventory</div>` +
      (goods.length
        ? goods
            .map(g => {
              const live = unitPrice(postMarket(), g.type, basePrice(g.type.replace(/^RPG_ITEM_/, '')));
              return (
                `<div class="rpg-item"><span>${g.label} <small>×${g.qty} · ${live}c</small></span><span></span>` +
                (g.type === 'RPG_ITEM_RATION' ? `<button class="rpg-btn" data-a="eat">Eat</button>` : `<span></span>`) +
                `</div>`
              );
            })
            .join('')
        : `<div class="rpg-dim">Empty — gather ore and scrap out there.</div>`) +
      `<div class="rpg-section">Ships &amp; installations (${deeds.length})</div>` +
      (deeds.length
        ? deeds.map(d => `<div class="rpg-row"><span>${d.type}</span><small class="rpg-dim">${d.kind}</small></div>`).join('')
        : `<div class="rpg-dim">None yet.</div>`);
    invEl.querySelector('[data-a="close"]').addEventListener('click', closeInv);
    invEl.querySelectorAll('[data-a="eat"]').forEach(b =>
      b.addEventListener('click', () => {
        useRation();
        renderInv();
      })
    );
    invEl.querySelectorAll('[data-a^="drop:"]').forEach(b =>
      b.addEventListener('click', () => {
        abandonMission(board, b.dataset.a.slice(5));
        clearPoiMarks(b.dataset.a.slice(5));
        say('contract dropped');
        persistNow();
        renderInv();
      })
    );
  };
  const openInv = () => {
    clearKeys();
    if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
    if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
    if (journalOpen) closeJournal();
    invOpen = true;
    invEl.removeAttribute('hidden');
    renderInv();
    if (document.exitPointerLock) document.exitPointerLock();
  };
  const closeInv = () => {
    clearKeys();
    invOpen = false;
    invEl.setAttribute('hidden', '');
  };

  // Diario de misiones (tecla J/Q): misiones en curso con progreso real.
  const questEl = document.createElement('div');
  questEl.id = 'rpgQuests';
  questEl.className = 'rpg-panel';
  questEl.setAttribute('hidden', '');
  rpgHud.appendChild(questEl);
  const trackerEl = document.createElement('div');
  trackerEl.id = 'rpgTracker';
  trackerEl.className = 'rpg-panel';
  rpgHud.appendChild(trackerEl);
  // Radar abajo-izquierda estilo escuadra naranja (N fijo, norte = +Y).
  const radarEl = document.createElement('div');
  radarEl.id = 'rpgRadar';
  radarEl.className = 'rpg-panel';
  radarEl.innerHTML =
    `<div class="rpg-radar-head"><span>RADAR</span><span class="rpg-radar-n">N</span><span></span></div>` +
    `<canvas width="184" height="184"></canvas>`;
  rpgHud.appendChild(radarEl);
  const radarCv = radarEl.querySelector('canvas');
  const rctx = radarCv.getContext('2d');
  const RADAR_RANGE = Math.max(400, side * 0.3);
  const radarPlot = (x, y) => {
    const dx = x - pos.x;
    const dy = y - pos.y;
    const d = Math.hypot(dx, dy) || 0.0001;
    const k = d > RADAR_RANGE ? RADAR_RANGE / d : 1;
    const R = 86;
    return { sx: 92 + (dx * k * R) / RADAR_RANGE, sy: 92 - (dy * k * R) / RADAR_RANGE, far: d > RADAR_RANGE };
  };
  const radarTri = (sx, sy, size, color) => {
    rctx.fillStyle = color;
    rctx.beginPath();
    rctx.moveTo(sx, sy - size);
    rctx.lineTo(sx + size * 0.8, sy + size * 0.7);
    rctx.lineTo(sx - size * 0.8, sy + size * 0.7);
    rctx.closePath();
    rctx.fill();
  };
  const drawRadar = () => {
    const W = 184;
    rctx.clearRect(0, 0, W, W);
    rctx.save();
    // Fondo circular recortado.
    rctx.beginPath();
    rctx.arc(92, 92, 86, 0, Math.PI * 2);
    rctx.fillStyle = 'rgba(3,7,11,0.9)';
    rctx.fill();
    rctx.clip();
    // Anillos + cruz.
    rctx.strokeStyle = 'rgba(200,220,230,0.35)';
    rctx.lineWidth = 1;
    for (const r of [86, 57, 29]) {
      rctx.beginPath();
      rctx.arc(92, 92, r, 0, Math.PI * 2);
      rctx.stroke();
    }
    rctx.strokeStyle = 'rgba(200,220,230,0.25)';
    rctx.beginPath();
    rctx.moveTo(6, 92);
    rctx.lineTo(178, 92);
    rctx.moveTo(92, 6);
    rctx.lineTo(92, 178);
    rctx.stroke();
    // Recursos cercanos.
    for (const p of cast.pickups) {
      if (p.taken) continue;
      const { sx, sy } = radarPlot(p.x, p.y);
      if (sx < 6 || sx > 178 || sy < 6 || sy > 178) continue;
      rctx.fillStyle = p.item === 'RPG_ITEM_ORE' ? '#c9a227' : p.item === 'RPG_ITEM_SCRAP' ? '#9aa3ad' : '#7dffb0';
      rctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
    }
    // NPCs.
    for (const npc of cast.npcs) {
      const { sx, sy } = radarPlot(npc.x, npc.y);
      rctx.fillStyle = '#ffd98a';
      rctx.save();
      rctx.translate(sx, sy);
      rctx.rotate(Math.PI / 4);
      rctx.fillRect(-3, -3, 6, 6);
      rctx.restore();
    }
    // Landed ship (board it to open the galaxy map).
    if (cast.ship) {
      const { sx, sy } = radarPlot(cast.ship.x, cast.ship.y);
      rctx.fillStyle = '#ffffff';
      rctx.fillRect(sx - 3, sy - 3, 6, 6);
    }
    // Objetivos de contratos activos: triángulos rojos como la referencia.
    for (const m of board.active) {
      const o = m.objective;
      if (!o) continue;
      if (o.type === 'visit' || o.type === 'assault' || o.type === 'bounty')
        for (const s of o.spots) {
          if (s.done) continue;
          const { sx, sy } = radarPlot(s.x, s.y);
          radarTri(sx, sy, 6, '#ff3b30');
        }
      else if (o.type === 'courier' && !o.pickedUp) {
        const { sx, sy } = radarPlot(o.x, o.y);
        radarTri(sx, sy, 6, '#ff3b30');
      }
    }
    // Jugador al centro, verde, orientado según yaw (norte = +Y).
    rctx.save();
    rctx.translate(92, 92);
    rctx.rotate(Math.PI / 2 - yaw);
    rctx.fillStyle = '#2dffa0';
    rctx.beginPath();
    rctx.moveTo(0, -9);
    rctx.lineTo(6, 7);
    rctx.lineTo(-6, 7);
    rctx.closePath();
    rctx.fill();
    rctx.restore();
    rctx.restore();
    // Aro exterior.
    rctx.strokeStyle = 'rgba(200,220,230,0.5)';
    rctx.beginPath();
    rctx.arc(92, 92, 86, 0, Math.PI * 2);
    rctx.stroke();
  };
  const missionProgress = m => {
    const o = m.objective;
    if (!o) return '';
    if (o.type === 'deliver') return `${Math.min(count(bag, o.item), o.qty)}/${o.qty}x — entrégalo a ${o.to}`;
    if (o.type === 'courier') return o.pickedUp ? `vuelve con ${o.to}` : 'encuentra el alijo';
    if (o.type === 'visit') return `${o.spots.filter(x => x.done).length}/${o.spots.length} puntos`;
    if (o.type === 'assault') return `${(o.spots || []).filter(x => x.done).length}/${(o.spots || []).length} campamentos`;
    if (o.type === 'bounty')
      return `${(o.spots || []).filter(x => x.done).length}/${(o.spots || []).length} muster${o.battleWon ? ' · won — turn in' : ' · deploy [J]'}`;
    if (o.type === 'profit') return `${o.earned || 0}/${o.amount}c comerciados`;
    return '';
  };
  const renderJournal = () => {
    const ready = m => {
      try {
        return readyToTurnIn(m, t => count(bag, t));
      } catch {
        return false;
      }
    };
    let body =
      `<div class="rpg-head"><h2>Contracts</h2><span class="rpg-kicker">${board.active.length} en curso · día ${sim.day}</span><button class="rpg-close" data-a="close">×</button></div>`;
    if (!board.active.length)
      body += `<div class="rpg-dim">Sin contratos. Habla con SORA (entregas/comercio) o KELL (nivel 2+: patrullas/correo/asalto, nivel 3+: caza). Pulsa J para cerrar.</div>`;
    for (const m of board.active) {
      const isReady = ready(m);
      body +=
        `<div class="rpg-item"><span>${m.title}<br><small class="rpg-dim">${m.giver} · ${missionProgress(m)} · +${m.reward.credits}c · +${m.reward.xp} XP${
          isReady ? ' · <b>LISTO: vuelve a ' + (m.objective.to || m.giver) + '</b>' : ''
        }</small></span>${m.objective?.type === 'bounty' ? `<button class="rpg-btn" data-a="deploy:${m.id}">Deploy</button>` : '<span></span>'}<button class="rpg-btn" data-a="abandon:${m.id}">Drop</button></div>`;
    }
    if (board.done.length)
      body += `<div class="rpg-section">Completadas (${board.done.length})</div><div class="rpg-dim">${board.done
        .slice(-5)
        .map(m => m.title)
        .join(' · ')}</div>`;
    body += `<div class="rpg-dim">J/Q abre/cierra · I inventario · habla con el NPC para entregar</div>`;
    questEl.innerHTML = body;
    questEl.querySelector('[data-a="close"]')?.addEventListener('click', closeJournal);
    questEl.querySelectorAll('[data-a^="deploy:"]').forEach(b =>
      b.addEventListener('click', () => {
        const m = board.active.find(x => x.id === b.dataset.a.slice(7));
        if (!m) return;
        deployToBattle(m);
      })
    );
    questEl.querySelectorAll('[data-a^="abandon:"]').forEach(b =>
      b.addEventListener('click', () => {
        const id = b.dataset.a.slice(8);
        abandonMission(board, id);
        clearPoiMarks(id);
        say('contract dropped');
        persistNow();
        renderJournal();
        renderTracker();
      })
    );
  };
  const renderTracker = () => {
    if (!board.active.length) {
      trackerEl.innerHTML = `<span class="rpg-kicker">Contracts</span><span class="rpg-dim">Sin contratos — J para ver · habla con SORA</span>`;
      return;
    }
    trackerEl.innerHTML =
      `<span class="rpg-kicker">Contracts (${board.active.length}) [J]</span>` +
      board.active
        .slice(0, 4)
        .map(m => {
          let ok = false;
          try {
            ok = readyToTurnIn(m, t => count(bag, t));
          } catch {}
          return `<span>${ok ? '✔ ' : '· '}${m.title} <small class="rpg-dim">— ${missionProgress(m)}</small></span>`;
        })
        .join('');
  };
  const refreshMissionsUI = () => {
    if (journalOpen) renderJournal();
    renderTracker();
  };
  const openJournal = () => {
    clearKeys();
    if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
    if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
    if (invOpen) closeInv();
    if (talkingTo) closeDialog();
    journalOpen = true;
    questEl.removeAttribute('hidden');
    renderJournal();
    if (document.exitPointerLock) document.exitPointerLock();
  };
  const closeJournal = () => {
    clearKeys();
    journalOpen = false;
    questEl.setAttribute('hidden', '');
  };

  // Menú ingame (Esc sin paneles): pausa y vuelta al menú principal.
  let menuOpen = false;
  const menuEl = document.createElement('div');
  menuEl.id = 'rpgMenu';
  menuEl.className = 'rpg-panel';
  menuEl.setAttribute('hidden', '');
  rpgHud.appendChild(menuEl);
  const renderMenu = () => {
    menuEl.innerHTML =
      `<div class="rpg-menu-native"><div class="rpg-title">Main menu</div>` +
      `<div class="rpg-sub">${player.name || 'Pilot'}${flags.faction ? ` · ${flags.faction}` : ''}${flags.profession ? ` ${flags.profession}` : ''} · seed ${seed} ${biome} · day ${sim.day}</div>` +
      `<div class="rpg-sub">Progress autosaves as you play.</div>` +
      `<div class="rpg-stack"><button class="rpg-btn" data-a="resume">Resume</button>` +
      `<button class="rpg-btn" data-a="main">Quit to main menu</button></div>` +
      `<div class="rpg-note" data-a="note"></div></div>`;
    menuEl.querySelector('[data-a="resume"]')?.addEventListener('click', closeMenu);
    menuEl.querySelector('[data-a="main"]')?.addEventListener('click', () => {
      try {
        persistNow();
      } catch {}
      location.href = 'play.html';
    });
  };
  const openMenu = () => {
    clearKeys();
    if (typeof travelOpen !== 'undefined' && travelOpen) closeTravel();
    if (invOpen) closeInv();
    if (typeof journalOpen !== 'undefined' && journalOpen) closeJournal();
    if (talkingTo) closeDialog();
    menuOpen = true;
    renderMenu();
    menuEl.removeAttribute('hidden');
    if (document.exitPointerLock) document.exitPointerLock();
  };
  const closeMenu = () => {
    clearKeys();
    menuOpen = false;
    menuEl.setAttribute('hidden', '');
  };

  // Landed ship: the exact ALO fighter picked at creation, parked by the
  // spawn. Board it (E) to open the galaxy map and travel. The placeholder
  // hull shows until the real model arrives (or stays when no game data).
  // Scale follows the soldier figure (SOLDIER_H ~= 1.8 m): a 12.5 m X-Wing
  // is ~7 soldier heights long.
  const SHIP_DX = -150;
  const SHIP_DY = -90;
  const SHIP_SIZE = SOLDIER_H * 7; // target length in world units, whatever the authoring scale
  const spawnShip = () => {
    if (cast.ship) scene.remove(cast.ship.group);
    const type = flags.ship || 'Light shuttle';
    const x = Math.min(side, Math.max(0, side / 2 + SHIP_DX));
    const y = Math.min(side, Math.max(0, side / 2 + SHIP_DY));
    const group = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(150, 70, 30),
      new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.55, metalness: 0.35 })
    );
    hull.position.z = 15;
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(151, 18, 8),
      new THREE.MeshStandardMaterial({ color: 0x9be7ff, emissive: 0x1a3a44, roughness: 0.4 })
    );
    stripe.position.z = 32;
    const tag = makeTag(THREE, type, '#9be7ff');
    tag.position.z = 85;
    group.add(hull, stripe, tag);
    group.position.set(x, y, heightAt(queryH, x, y));
    scene.add(group);
    cast.ship = { type, x, y, group, placeholders: [hull, stripe] };
    if (flags.ship) loadShipModel(flags.ship, group);
  };
  /** Swap the placeholder hull for the real ALO model of the deed ship. */
  const loadShipModel = async (typeName, group) => {
    try {
      const [{ db, loadGameData }, { loadModel }] = await Promise.all([
        import('../../gamedata.js'),
        import('../../model.js')
      ]);
      dbReady ||= loadGameData(() => {});
      await dbReady;
      if (dead || !cast.ship || cast.ship.group !== group) return;
      let t = null;
      try {
        t = db.type(typeName);
      } catch {
        t = null;
      }
      if (!t) return; // unknown to this data: honest placeholder stays
      try {
        const members = t.list('Squadron_Units');
        if (members.length && db.type(members[0])) t = db.type(members[0]);
      } catch {}
      let file = '';
      try {
        file = t.str('Space_Model_Name') || t.str('Land_Model_Name') || '';
      } catch {
        file = '';
      }
      if (!file.trim()) return;
      const inst = await loadModel(file.trim()).catch(() => null);
      if (!inst || dead || !cast.ship || cast.ship.group !== group) return;
      const size = new THREE.Box3().setFromObject(inst.root).getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      inst.root.scale.multiplyScalar(SHIP_SIZE / maxDim);
      const grown = new THREE.Box3().setFromObject(inst.root);
      inst.root.position.z -= grown.min.z; // wheels down on the dirt
      for (const o of cast.ship.placeholders || []) o.visible = false;
      group.add(inst.root);
      cast.ship.model = inst.root;
    } catch {}
  };

  // Galaxy map (boarded ship): real planets from the game data when mounted,
  // plus manual coordinates. Travel keeps the pilot and drops planet-bound
  // contracts, so it is blocked while any contract is active.
  let travelOpen = false;
  const travelEl = document.createElement('div');
  travelEl.id = 'rpgTravel';
  travelEl.className = 'rpg-panel';
  travelEl.setAttribute('hidden', '');
  rpgHud.appendChild(travelEl);
  const doTravel = (destSeed, destBiome) => {
    if (board.active.length) {
      say('turn in or drop your contracts first [J] — they belong to this planet');
      return;
    }
    let state = null;
    try {
      state = buildTravelState(
        {
          player: summarize(player),
          inventory: { items: { ...bag.items } },
          reputations: { ...reps },
          properties: deeds.map(d => ({ ...d })),
          flags: { ...flags },
          missions: { done: board.done.map(m => ({ ...m })) }
        },
        destSeed,
        destBiome
      );
    } catch (e) {
      say(`cannot travel: ${e.message}`);
      return;
    }
    persistNow();
    const r = saveRpg('explore', state);
    if (!r.ok) {
      say(`cannot travel: ${r.reason}`);
      return;
    }
    location.href = `rpg.html?planet=${destSeed}&biome=${destBiome}&n=${n}`;
  };
  const renderTravel = async () => {
    const shipName = cast.ship?.type || 'ship';
    travelEl.innerHTML =
      `<div class="rpg-h2">Galaxy map <span class="rpg-kicker">aboard ${shipName}</span></div>` +
      `<div class="rpg-dim">Travel keeps pilot, cargo, standing and ship. Contracts stay on this planet${board.active.length ? ` — <b>${board.active.length} active: turn in or drop first</b>` : ''}.</div>` +
      `<div data-dests><div class="rpg-dim">reading star charts…</div></div>` +
      `<div class="rpg-section">Manual coordinates</div>` +
      `<div class="rpg-row"><span>Seed <input data-tseed type="number" value="${seed}" style="width:90px;background:#020608;border:1px solid rgba(195,171,2,.4);color:#fdf8d4;padding:4px 6px;font:inherit"></span>` +
      `<span>Biome <select data-tbiome style="background:#020608;border:1px solid rgba(195,171,2,.4);color:#fdf8d4;padding:4px 6px;font:inherit">${['arid', 'snow', 'forest', 'grass', 'volcanic', 'swamp', 'urban'].map(b => `<option value="${b}"${b === biome ? ' selected' : ''}>${b}</option>`).join('')}</select>` +
      `<button class="rpg-btn" data-a="go-custom">Travel</button></span></div>` +
      `<div class="rpg-actions"><button class="rpg-btn" data-a="back">Back [Esc]</button></div>`;
    const destBox = travelEl.querySelector('[data-dests]');
    travelEl.querySelector('[data-a="back"]')?.addEventListener('click', closeTravel);
    travelEl.querySelector('[data-a="go-custom"]')?.addEventListener('click', () => {
      const s = parseInt(travelEl.querySelector('[data-tseed]').value, 10);
      const b = travelEl.querySelector('[data-tbiome]').value;
      if (!Number.isInteger(s)) return say('pick a numeric seed');
      doTravel(s, b);
    });
    try {
      const { loadGalaxyData } = await import('../galaxy-sim/data.js');
      const data = await loadGalaxyData();
      const worlds = data.planets.map(travelWorld);
      destBox.innerHTML =
        `<div class="rpg-section">Known worlds (${worlds.length})</div>` +
        worlds
          .map(
            (w, i) =>
              `<div class="rpg-item"><span>${w.name}<br><small class="rpg-dim">${w.terrain} · lands as ${w.biome} · seed ${w.seed}</small></span><span></span><button class="rpg-btn" data-a="go:${i}">Travel</button></div>`
          )
          .join('');
      destBox.querySelectorAll('[data-a^="go:"]').forEach(btn =>
        btn.addEventListener('click', () => {
          const w = worlds[parseInt(btn.dataset.a.slice(3), 10)];
          if (w) doTravel(w.seed, w.biome);
        })
      );
    } catch (e) {
      destBox.innerHTML = `<div class="rpg-dim">No star charts (mount the game) — use manual coordinates below.</div>`;
    }
    if (travelEl.hasAttribute('hidden')) return; // closed while charts loaded
  };
  const openTravel = () => {
    clearKeys();
    if (invOpen) closeInv();
    if (typeof journalOpen !== 'undefined' && journalOpen) closeJournal();
    if (talkingTo) closeDialog();
    if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
    travelOpen = true;
    travelEl.removeAttribute('hidden');
    renderTravel();
    if (document.exitPointerLock) document.exitPointerLock();
  };
  const closeTravel = () => {
    clearKeys();
    travelOpen = false;
    travelEl.setAttribute('hidden', '');
  };

  const findTarget = () => {
    let best = null,
      bestD = INTERACT_REACH;
    for (const npc of cast.npcs) {
      const d = Math.hypot(npc.x - pos.x, npc.y - pos.y);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'npc', ref: npc };
      }
    }
    for (const p of cast.pickups) {
      if (p.taken) continue;
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'pickup', ref: p };
      }
    }
    if (cast.ship) {
      const d = Math.hypot(cast.ship.x - pos.x, cast.ship.y - pos.y);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'ship', ref: cast.ship };
      }
    }
    return best;
  };

  const closeDialog = () => {
    clearKeys();
    talkingTo = null;
    dialog.setAttribute('hidden', '');
  };

  const offersCtx = npc => ({
    seed,
    day: sim.day,
    side,
    giver: npc.name,
    level: player.level,
    repScore: f => scoreOf(reps, f),
    atWar: warNow()
  });

  const renderContracts = npc => {
    const ctx = offersCtx(npc);
    shownOffers = generateOffers(ctx, 3);
    const locked = lockedOffers(npc.name);
    const desc = m => {
      const o = m.objective;
      if (o.type === 'deliver') return `deliver ${o.qty}x ${labelOf(o.item)}`;
      if (o.type === 'courier') return o.pickedUp ? 'return to ' + o.to : 'fetch the cache';
      if (o.type === 'visit') return `${o.spots.filter(s => s.done).length}/${o.spots.length} waypoints`;
      if (o.type === 'assault') return `storm ${(o.spots || []).filter(s => s.done).length}/${(o.spots || []).length} camps (${o.spots?.[0]?.label || 'raiders'})`;
      if (o.type === 'bounty') return `muster ${(o.spots || []).filter(s => s.done).length}/${(o.spots || []).length} + real battle (${o.map || 'TATOOINE'})`;
      if (o.type === 'profit') return `earn ${o.amount}c trading (${o.earned || 0})`;
      return '';
    };
    let body =
      `<div class="rpg-h2">Contracts <span class="rpg-kicker">day ${sim.day} · ${npc.name}</span></div>` +
      `<div class="rpg-dim">El tablón cambia cada día. Los contratos aceptados no caducan.</div>`;
    const available = shownOffers.filter(m => !board.active.some(a => a.id === m.id));
    if (!available.length)
      body += `<div class="rpg-dim">No contracts right now — check back tomorrow or raise your level/standing.</div>`;
    for (const m of available) {
      const i = shownOffers.indexOf(m);
      body += `<div class="rpg-item"><span>${m.title}<br><small class="rpg-dim">${desc(m)} · +${m.reward.credits}c · +${m.reward.xp} XP</small></span><span></span><button class="rpg-btn" data-a="take:${i}">Take</button></div>`;
    }
    for (const m of locked)
      body += `<div class="rpg-item"><span>${m.title}<br><small class="rpg-dim">${m.locked}</small></span><span></span><span></span></div>`;
    const mine = board.active.filter(m => m.giver === npc.name);
    if (mine.length)
      body +=
        `<div class="rpg-section">Active (${mine.length})</div>` +
        mine
          .map(
            m =>
              `<div class="rpg-row"><span>${m.title}</span><small class="rpg-dim">${desc(m)}</small>${
                m.objective?.type === 'bounty' ? `<button class="rpg-btn" data-a="deploy:${m.id}">Deploy</button>` : ''
              }</div>`
          )
          .join('');
    body += `<div class="rpg-actions"><button class="rpg-btn" data-a="back">Back</button></div>`;
    dialog.innerHTML = body;
    dialog.querySelectorAll('button').forEach(b =>
      b.addEventListener('click', () => {
        const a = b.dataset.a;
        if (a === 'back') return renderDialog(npc);
        if (a?.startsWith('deploy:')) {
          const m = board.active.find(x => x.id === a.slice(7));
          if (!m) return;
          return deployToBattle(m);
        }
        if (a?.startsWith('take:')) {
          const offer = shownOffers[parseInt(a.slice(5), 10)];
          if (!offer) return;
          if (board.active.some(x => x.id === offer.id)) return renderContracts(npc);
          const m = acceptOffered(board, offer);
          spawnPoiMarks(m);
          say(`contract accepted: ${m.title}`);
          persistNow();
          if (invOpen) renderInv();
          refreshMissionsUI();
          return renderContracts(npc);
        }
      })
    );
  };

  const renderDialog = npc => {
    const rep = scoreOf(reps, SETTLERS);
    let body =
      `<div class="rpg-h2">${npc.name} <span class="rpg-kicker">${npc.role} · settlers ${standingLabel(rep)} (${rep})</span></div>` +
      `<div class="rpg-row"><span>Credits</span><b>${player.credits}</b></div>` +
      `<div class="rpg-row"><span>Ore ×${count(bag, 'RPG_ITEM_ORE')} · Scrap ×${count(bag, 'RPG_ITEM_SCRAP')} · Rations ×${count(bag, 'RPG_ITEM_RATION')}</span></div>`;
    if (npc.role === 'trader') {
      const market = postMarket();
      const ask = g => unitPrice(market, g, basePrice(g)).toFixed(0);
      body += `<div class="rpg-say">"Salvage in, supplies out. Prices on the board."</div>`;
      body += `<div class="rpg-actions"><button class="rpg-btn" data-a="sell-ore">Sell ore +${ask('ORE')}</button><button class="rpg-btn" data-a="sell-scrap">Sell scrap +${ask('SCRAP')}</button><button class="rpg-btn" data-a="buy-ration">Buy ration -${ask('RATION')} (${stockOf(market, 'RPG_ITEM_RATION')})</button></div>`;
    } else {
      body += `<div class="rpg-say">"Storm's coming. Stick to the flats, off-worlder."</div>`;
      body += `<div class="rpg-actions"><button class="rpg-btn" data-a="greet">Ask about the area</button></div>`;
    }
    const active = board.active.filter(m => m.giver === npc.name);
    const ready = active.filter(m => readyToTurnIn(m, t => count(bag, t)));
    for (const m of ready)
      body += `<div class="rpg-actions"><button class="rpg-btn" data-a="turnin:${m.id}">Turn in: ${m.title}</button></div>`;
    body += `<div class="rpg-actions"><button class="rpg-btn" data-a="contracts">Contracts (${active.length} active)</button><button class="rpg-btn" data-a="bye">Leave [Esc]</button></div>`;
    dialog.innerHTML = body;
    dialog.querySelectorAll('button').forEach(b =>
      b.addEventListener('click', () => {
        const a = b.dataset.a;
        if (a === 'bye') return closeDialog();
        if (a === 'contracts') return renderContracts(npc);
        if (a === 'back') return renderDialog(npc);
        if (a.startsWith('take:')) {
          const offer = shownOffers[parseInt(a.slice(5), 10)];
          if (!offer) return;
          const m = acceptOffered(board, offer);
          spawnPoiMarks(m);
          say(`contract accepted: ${m.title}`);
          persistNow();
          if (invOpen) renderInv();
          return renderContracts(npc);
        }
        if (a.startsWith('turnin:')) {
          const m = board.active.find(x => x.id === a.slice(7));
          if (!m || !readyToTurnIn(m, t => count(bag, t))) return say('not ready yet');
          if (m.objective?.type === 'bounty') {
            completeContract(m, 'battle');
            return renderDialog(npc);
          }
          if (m.objective.type === 'deliver') remove(bag, m.objective.item, m.objective.qty);
          const r = grantReward(m, player, { addCredits, gainXp }, reps, { adjust });
          completeMission(board, m);
          clearPoiMarks(m.id);
          toast(
            `<b>Contract complete</b><br>${m.title}<br><span class="rpg-dim">+${r.credits}c · +${r.xp} XP${r.leveled ? ` · LEVEL ${player.level}!` : ''} — saved</span>`
          );
          persistNow();
          if (invOpen) renderInv();
          refreshMissionsUI();
          return renderDialog(npc);
        }
        try {
          if (a === 'sell-ore' || a === 'sell-scrap') {
            const type = a === 'sell-ore' ? 'RPG_ITEM_ORE' : 'RPG_ITEM_SCRAP';
            const r = marketSell(postMarket(), bag, player, addCredits, type, 1, basePrice(type));
            if (!r.ok) return say('nothing to sell');
            gainXp(player, 5);
            adjust(reps, SETTLERS, 1);
            say(`sold for ${r.total}c`);
            for (const done of noteTrade(board, r.total)) completeContract(done, 'trade');
            persistNow();
            return renderDialog(npc);
          }
          if (a === 'buy-ration') {
            const r = marketBuy(postMarket(), bag, player, spendCredits, 'RPG_ITEM_RATION', 1, basePrice('RPG_ITEM_RATION'));
            if (!r.ok) return say(r.reason);
            say('ration stowed (R to eat)');
            persistNow();
            return renderDialog(npc);
          }
        } catch (e) {
          return say(`trade failed: ${e.message}`);
        }
        if (a === 'greet') {
          if (!flags.metGuard) {
            flags.metGuard = true;
            adjust(reps, SETTLERS, 5);
            gainXp(player, 10);
            say('the guard nods at you');
            persistNow();
          } else say('the guard is watching the storm');
          return renderDialog(npc);
        }
      })
    );
  };

  const openDialog = npc => {
    clearKeys();
    if (travelOpen) closeTravel();
    if (typeof menuOpen !== 'undefined' && menuOpen) closeMenu();
    if (journalOpen) closeJournal();
    talkingTo = npc;
    closeInv();
    dialog.removeAttribute('hidden');
    renderDialog(npc);
    if (document.exitPointerLock) document.exitPointerLock();
  };

  const labelOf = item =>
    item === 'RPG_ITEM_ORE' ? 'Raw ore' : item === 'RPG_ITEM_SCRAP' ? 'Salvage scrap' : item === 'RPG_ITEM_RATION' ? 'Field ration' : item;
  const completeContract = (m, how) => {
    const r = grantReward(m, player, { addCredits, gainXp }, reps, { adjust });
    completeMission(board, m);
    clearPoiMarks(m.id);
    let extra = '';
    if (m.objective?.type === 'assault' || m.objective?.type === 'bounty') {
      const relief = clearRaiders(sim);
      extra = `<br><span class="rpg-dim">${m.objective.type === 'bounty' ? 'Bounty claimed' : 'Camp cleared'} — Post restocked +${relief.ration} rations +${relief.ore} ore</span>`;
    }
    toast(
      '<b>Contract complete</b><br>' +
        m.title +
        '<br><span class="rpg-dim">+' +
        r.credits +
        'c &middot; +' +
        r.xp +
        ' XP' +
        (r.leveled ? ' &middot; LEVEL ' + player.level + '!' : '') +
        ' &mdash; saved</span>' +
        extra
    );
    persistNow();
    if (invOpen) renderInv();
    if (talkingTo) renderDialog(talkingTo);
    refreshMissionsUI();
  };
  const deployToBattle = m => {
    persistNow();
    say('deploying to battle — good hunting');
    const returnUrl = `rpg.html?planet=${seed}&biome=${biome}&n=${n}`;
    location.href = buildBattleUrl(m, returnUrl);
  };
  /** Resolve bounties whose real battle finished (outcome via localStorage). */
  const checkBattleOutcomes = () => {
    let changed = false;
    let store = null;
    try {
      store = globalThis.localStorage;
      if (!store) return false;
    } catch {
      return false;
    }
    for (const key of Object.keys(store)) {
      if (!key.startsWith('swr-rpg-battle:')) continue;
      const id = key.slice('swr-rpg-battle:'.length);
      const m = board.active.find(x => x.id === id);
      const out = readOutcome(store, id);
      if (!m) {
        if (out) consumeOutcome(store, id); // stale record: mission gone
        continue;
      }
      if (m.objective?.type !== 'bounty' || !out) continue;
      consumeOutcome(store, id);
      if (out.won) {
        m.objective.battleWon = true;
        completeContract(m, 'battle');
      } else {
        toast(
          `<b>Bounty failed</b><br>${m.title}<br><span class="rpg-dim">The target escaped — redeploy from [J] when ready</span>`
        );
        persistNow();
      }
      changed = true;
    }
    if (changed) refreshMissionsUI();
    return changed;
  };
  const collectPickup = p => {
    p.taken = true;
    scene.remove(p.mesh);
    add(bag, p.item, p.n);
    for (const done of notePickup(board, p.item, p.n)) completeContract(done, 'pickup');
    const gained = gainXp(player, 5);
    toast(
      `<b>Picked up</b><br>${labelOf(p.item)} ×${p.n}<br><span class="rpg-dim">+5 XP${gained ? ` · LEVEL ${player.level}!` : ''} — saved</span>`
    );
    persistNow();
    if (invOpen) renderInv();
    refreshMissionsUI();
  };

  const useRation = () => {
    if (!remove(bag, 'RPG_ITEM_RATION', 1)) return say('no rations (buy from SORA)');
    heal(player, RATION_HEAL);
    say(`ate a ration (+${RATION_HEAL} HP)`);
    persistNow();
    if (invOpen) renderInv();
  };

  if (restored) say('save loaded — welcome back');
  spawnShip(); // your fighter, parked by the landing zone
  // A battle launched from a bounty returns here via fresh page load.
  checkBattleOutcomes();
  const onVisBattle = () => {
    if (!document.hidden) {
      try {
        checkBattleOutcomes();
      } catch {}
    }
  };
  document.addEventListener('visibilitychange', onVisBattle);

  let frames = 0,
    fpsAt = performance.now(),
    fps = 0;
  let last = performance.now();
  // (declared above with the avatar: the upgrades read it on first pass)

  // Real-time sun shadows, simplified battle pass: the chunk material is the
  // engine terrain shader, so it already samples lighting.shadowMap. What
  // battles do in castShadows() (depth twins, async compiles) is overkill
  // for this small scene: one overrideMaterial depth render every 2nd frame
  // into the same uniforms is enough. Sky domes and name tags never cast.
  const SHADOW_HALF = 450;
  let shadowPass = null;
  const ensureShadowPass = () => {
    const size = shadowSize() || 1024;
    if (shadowPass && shadowPass.size === size) return shadowPass;
    if (shadowPass) {
      shadowPass.target.depthTexture.dispose();
      shadowPass.target.dispose();
    }
    const target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
    target.depthTexture = new THREE.DepthTexture(size, size);
    target.depthTexture.type = THREE.UnsignedIntType;
    target.depthTexture.compareFunction = THREE.LessEqualCompare;
    target.depthTexture.magFilter = target.depthTexture.minFilter = THREE.LinearFilter;
    return (shadowPass = {
      target,
      size,
      frame: 0,
      camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2),
      depthMat: new THREE.MeshDepthMaterial(),
      bias: new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    });
  };
  const renderShadowMap = () => {
    const S = ensureShadowPass();
    if (S.frame++ % 2 !== 0) return; // every 2nd frame, like the battles
    const dir = lighting.sunDir.value;
    const half = SHADOW_HALF,
      far = half * 3;
    const dz = Math.max(0.3, dir.z),
      k = 1 / Math.hypot(dir.x, dir.y, dz);
    const gz = heightAt(queryH, pos.x, pos.y);
    const cam = S.camera;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.near = 1;
    cam.far = far * 2;
    cam.position.set(pos.x + dir.x * k * far, pos.y + dir.y * k * far, gz + dz * k * far);
    cam.up.set(0, 0, 1);
    cam.lookAt(pos.x, pos.y, gz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const hidden = [];
    if (skyState && skyState.sky)
      for (const d of skyState.sky.children) {
        hidden.push([d, d.visible]);
        d.visible = false;
      }
    for (const npc of cast.npcs) {
      hidden.push([npc.tag, npc.tag.visible]);
      npc.tag.visible = false;
    }
    const prevOverride = scene.overrideMaterial;
    scene.overrideMaterial = S.depthMat;
    const prevTarget = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(S.target);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(prevTarget);
    } finally {
      scene.overrideMaterial = prevOverride;
      for (const [o, v] of hidden) o.visible = v;
    }
    lighting.shadowMatrix.value.copy(S.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    lighting.shadowMap.value = S.target.depthTexture;
    lighting.shadowTexel.value = 1 / S.size;
    lighting.shadowOn.value = 1;
  };

  const tick = now => {
    if (dead) return;
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frames++;
    if (now - fpsAt > 500) {
      fps = Math.round((frames * 1000) / (now - fpsAt));
      frames = 0;
      fpsAt = now;
    }

    // Sin movimiento mientras se habla o se mira el inventario/diario: evita
    // que el avatar siga andando detrás del diálogo con una tecla atascada.
    const uiOpen = talkingTo || invOpen || journalOpen || menuOpen || travelOpen;
    const fwd = uiOpen ? 0 : (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const strafe = uiOpen ? 0 : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const wantSprint = !uiOpen && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const moving = fwd !== 0 || strafe !== 0;
    // Firing like the hangar pilot: held left button with pointer locked.
    const firing = !uiOpen && mouseDown && document.pointerLockElement === renderer.domElement;
    const sprinting = wantSprint && moving && spendEnergy(player, SPRINT_DRAIN * dt);
    if (!sprinting) restoreEnergy(player, ENERGY_REGEN * dt);
    const speed = sprinting ? RUN : WALK;
    const moved = stepPlane(pos.x, pos.y, yaw, fwd, strafe, speed, dt);
    pos.x = Math.min(side, Math.max(0, moved.x));
    pos.y = Math.min(side, Math.max(0, moved.y));

    // Gravity + ground clamp via the same query the battles use.
    const groundZ = heightAt(queryH, pos.x, pos.y);
    if (!uiOpen && keys.has('Space') && pos.z <= groundZ + 0.5 && spendEnergy(player, JUMP_COST)) vy = JUMP_VEL;
    vy -= GRAVITY * dt;
    pos.z = Math.max(groundZ, pos.z + vy * dt);
    if (pos.z === groundZ) vy = 0;

    // Hangar walk: the body turns toward the move direction and snaps to the
    // aim while firing (ATTACKIDLE pose); the camera boom shortens as you aim.
    if (moving && !firing) {
      const wx = Math.cos(yaw) * fwd + Math.sin(yaw) * strafe,
        wy = Math.sin(yaw) * fwd - Math.cos(yaw) * strafe;
      face += wrapAngle(Math.atan2(wy, wx) - face) * Math.min(1, dt * 10);
    }
    if (firing) face = yaw;
    aimK += ((firing ? 1 : 0) - aimK) * Math.min(1, dt * 10);
    if (firing) shoot();
    avatarHolder.position.set(pos.x, pos.y, pos.z);
    // Land holders face heading + PI/2 (the authored forward is -Y).
    avatarHolder.rotation.z = face + Math.PI / 2;
    stepFigure(avatarFigure, dt, moving, firing);

    // NPCs idle on their posts, facing the avatar when it comes close.
    for (const npc of cast.npcs) {
      if (!npc.figure) continue;
      npc.holder.position.set(npc.x, npc.y, heightAt(queryH, npc.x, npc.y));
      npc.holder.rotation.z = Math.atan2(pos.y - npc.y, pos.x - npc.x) + Math.PI / 2;
      stepFigure(npc.figure, dt, false, false);
    }
    stepBolts(dt);

    const boom = EYE_BACK * (1 - FOOT_AIM * aimK),
      sideShift = FOOT_SIDE * aimK,
      camX = pos.x - Math.cos(yaw) * boom + Math.sin(yaw) * sideShift,
      camY = pos.y - Math.sin(yaw) * boom - Math.cos(yaw) * sideShift;
    let camZ = pos.z + EYE_UP + Math.sin(pitch) * boom;
    camZ = Math.max(camZ, heightAt(queryH, camX, camY) + 8);
    camera.position.set(camX, camY, camZ);
    camera.lookAt(pos.x, pos.y, pos.z + (avatarFigure ? avatarFigure.height * 0.62 : 24));
    camera.updateMatrixWorld(); // keep matrixWorldInverse fresh for the ring projection below
    renderShadowMap();

    if (streamStats) {
      const { cx, cy } = chunkOf(pos.x, pos.y);
      const wanted = selectChunks(cx, cy, streamStats.gridChunks, LOAD_RADIUS);
      streamStats.evict(wanted);
      if (!tick.q || tick.qCx !== cx || tick.qCy !== cy) {
        tick.qCx = cx;
        tick.qCy = cy;
        const have = new Set(streamStats.loaded.keys());
        tick.q = wanted.filter(w => !have.has(keyOf(w.cx, w.cy, w.lod)));
      }
      let budget = CHUNK_BUILD_PER_FRAME;
      while (budget-- > 0 && tick.q.length) {
        const spec = tick.q.shift();
        if (streamStats.loaded.has(keyOf(spec.cx, spec.cy, spec.lod))) continue;
        streamStats.buildOne(spec);
      }
    }

    // HITO 5 living market: the sim breathes in real time (a day per while),
    // so shelves refill, prices drift and traders reroute while you walk.
    simClock += dt;
    if (simClock >= SIM_DAY_SECONDS) {
      simClock = 0;
      tickSim(sim, 1);
      persistNow();
      if (talkingTo) renderDialog(talkingTo);
      if (invOpen) renderInv();
      refreshMissionsUI();
    }
    // Los nodos se regeneran en el sitio para que siempre haya algo que farmear.
    tick.respawn ??= 0;
    tick.respawn += dt;
    if (tick.respawn >= 25) {
      tick.respawn = 0;
      const taken = cast.pickups.filter(p => p.taken);
      if (taken.length) {
        const p = taken[0];
        p.taken = false;
        p.mesh.position.set(p.x, p.y, heightAt(queryH, p.x, p.y) + 6);
        scene.add(p.mesh);
        persistNow();
      }
    }

    const s = surfaceAt(queryS, pos.x, pos.y);
    // HITO 7 live tracking: waypoints, POI spin. Los contratos no expiran.
    for (const done of noteVisit(board, pos.x, pos.y)) {
      completeContract(done, 'visit');
    }
    let journalDirty = false;
    for (const m of noteCourier(board, pos.x, pos.y)) {
      clearPoiMarks(m.id);
      toast('<b>Cache secured</b><br>return to ' + m.objective.to);
      persistNow();
      journalDirty = true;
    }
    if (journalDirty) refreshMissionsUI();
    for (const b of poiSpinners) b.rotation.y += dt * 1.5;
    const target = uiOpen ? null : findTarget();
    // Hold-to-confirm: E acts on the target, R eats a ration. The ring
    // fills over HOLD_TIME; releasing early (or walking away) cancels.
    const eDown = !uiOpen && keys.has('KeyE');
    const rDown = !uiOpen && keys.has('KeyR');
    const want = eDown && target ? 'E' : rDown && count(bag, 'RPG_ITEM_RATION') > 0 ? 'R' : null;
    if (want && holdArmed) {
      if (holdKey !== want) {
        holdKey = want;
        holdT = 0;
      } else holdT += dt;
      if (holdT >= HOLD_TIME) {
        holdArmed = false; // require release before the next charge
        if (want === 'E') {
          if (target.kind === 'npc') openDialog(target.ref);
          else if (target.kind === 'ship') openTravel(target.ref);
          else collectPickup(target.ref);
        } else useRation();
      }
    } else {
      holdT = 0;
      holdKey = want;
      if (!eDown && !rDown) holdArmed = true;
    }
    const ringLetter = want || (target ? 'E' : null);
    if (!uiOpen && ringLetter) {
      // Anchor the ring above the avatar's head in screen space. The anchor
      // sits just over head height: any higher falls outside the frame at
      // chase-camera distance (verified: +96 lands at NDC y=1.21, offscreen).
      // Clamp as a safety net so the ring can never leave the viewport.
      ringPos.set(pos.x, pos.y, pos.z + 64).project(camera);
      if (ringPos.z < 1) {
        const nx = Math.max(-0.95, Math.min(0.95, ringPos.x));
        const ny = Math.max(-0.95, Math.min(0.95, ringPos.y));
        ring.style.display = 'block';
        ring.style.left = `${(nx * 0.5 + 0.5) * innerWidth}px`;
        ring.style.top = `${(-ny * 0.5 + 0.5) * innerHeight}px`;
        ringKey.textContent = ringLetter;
        ringLabel.textContent = target
          ? target.kind === 'npc'
            ? `talk to ${target.ref.name}`
            : target.kind === 'ship'
              ? `board ${target.ref.type}`
              : 'pick up'
          : want === 'R'
            ? 'eat ration'
            : '';
        ringBar.style.strokeDashoffset = RING_C * (1 - Math.min(1, holdKey === ringLetter ? holdT / HOLD_TIME : 0));
      } else ring.style.display = 'none';
    } else ring.style.display = 'none';
    // Dev readout: which branch hides the ring (target? projection?).
    ring.dataset.dbg = `tgt=${target ? target.kind + ':' + (target.ref.name || target.ref.id) : '-'} z=${ringPos.z.toFixed(2)} disp=${ring.style.display}`;
    const prompt = talkingTo
      ? ' [Esc] leave'
      : menuOpen
        ? ' [Esc] resume'
        : journalOpen
          ? ' [J] close contracts'
          : invOpen
            ? ' [I] close'
            : target
              ? target.kind === 'npc'
                ? ` hold [E] talk to ${target.ref.name}`
                : target.kind === 'ship'
                  ? ` hold [E] board ${target.ref.type}`
                  : ' hold [E] pick up'
              : ' [Esc] menu';
    hudLine.textContent =
      `x=${Math.round(pos.x)} y=${Math.round(pos.y)} z=${Math.round(pos.z)} surface=${SURFACES[s] ?? s} fps=${fps}` +
      ` hp=${Math.round(player.health)} en=${Math.round(player.energy)} cr=${player.credits} L${player.level}` +
      prompt +
      ` [${ring.dataset.dbg}]`;
    // Bottom-right vitals mirror the inventory bars every frame.
    vit.hp.style.width = `${Math.round((player.health / player.maxHealth) * 100)}%`;
    cross.style.display = !uiOpen && document.pointerLockElement === renderer.domElement ? 'block' : 'none';
    vit.en.style.width = `${Math.round((player.energy / player.maxEnergy) * 100)}%`;
    vit.xp.style.width = `${player.level < MAX_LEVEL ? Math.round((player.xp / xpForLevel(player.level)) * 100) : 100}%`;
    vit.hpnum.textContent = `${Math.round(player.health)}/${player.maxHealth}`;
    vit.ennum.textContent = `${Math.round(player.energy)}/${player.maxEnergy}`;
    if (streamStats) {
      let l0 = 0,
        instances = 0;
      for (const e of streamStats.loaded.values()) {
        if (e.lod === 0) l0++;
        instances += e.placements;
      }
      const tris = renderer.info.render.triangles;
      const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
      hudStream.innerHTML = `<br>chunks=${streamStats.loaded.size} (L0=${l0}) tris=${tris} inst=${instances}${mem !== null ? ` mem=${mem}MB` : ''}<br>`;
    }

    // Engine cloud drift (baked terrain clouds move with the map wind).
    if (groundMesh && groundMesh.userData.tick) groundMesh.userData.tick(dt);
    if (sharedMat && terrain && terrain.clouds) {
      const drift = driftOf(terrain);
      sharedMat.uniforms.cloudAt.value.x += drift[0] * dt;
      sharedMat.uniforms.cloudAt.value.y += drift[1] * dt;
    }
    // Authored skydome first (domes track the eye), then the world.
    renderer.clear();
    if (skyState && skyState.sky) {
      for (const f of skyState.ticks) f(dt);
      // Slow dome turn + gentle sun arc on the same clock: clouds visibly
      // drift while light breathes between noon and golden hour. Never full
      // night: the baked skydome textures hold daylight (engine limit).
      if (skyState.spinners && skyState.uniforms && skyState.bases) {
        skyState.spin = (skyState.spin + dt * SKY_YAW_RATE) % (Math.PI * 2);
        const k = 0.5 + 0.5 * Math.sin(skyState.spin);
        const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), skyState.spin * 0.25);
        for (const s of skyState.spinners) s.node.quaternion.copy(yaw).multiply(s.base);
        const U = skyState.uniforms,
          B = skyState.bases,
          f = 0.72 + 0.28 * k;
        U.sunColor.value.copy(B.sunColor).multiplyScalar(f);
        U.sunColor.value.r = Math.min(2, U.sunColor.value.r + (1 - k) * 0.25 * B.sunColor.r);
        U.fillColor.value.copy(B.fillColor).multiplyScalar(0.8 + 0.2 * k);
        U.ambient.value.copy(B.ambient).multiplyScalar(0.85 + 0.15 * k);
        U.fogTint.value.copy(B.fogTint).multiplyScalar(0.85 + 0.15 * k);
      }
      for (const d of skyState.sky.children) d.position.setFromMatrixPosition(camera.matrixWorld);
      skyState.drawSky(renderer, skyState.sky, camera);
      renderer.clearDepth();
    }
    renderer.render(scene, camera);
    try {
      drawRadar();
    } catch {}
  };
  requestAnimationFrame(tick);
  renderTracker();
  try {
    drawRadar();
  } catch {}

  return {
    terrain,
    get position() {
      return { ...pos };
    },
    dispose() {
      dead = true;
      closeDialog();
      closeInv();
      try {
        closeJournal();
      } catch {}
      try {
        closeMenu();
      } catch {}
      try {
        closeTravel();
      } catch {}
      removeEventListener('resize', onResize);
      removeEventListener('keydown', kd);
      removeEventListener('keyup', ku);
      removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('visibilitychange', onVisBattle);
      removeEventListener('mousemove', onMouse);
      removeEventListener('mousedown', onDown);
      removeEventListener('mouseup', onUp);
      renderer.domElement.removeEventListener('click', onClick);
      for (const b of bolts) {
        scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        b.mesh.material.dispose();
      }
      bolts.length = 0;
      hud.remove();
      dialog.remove();
      ring.remove();
      cross.remove();
      invEl.remove();
      try {
        questEl.remove();
        trackerEl.remove();
        radarEl.remove();
        menuEl.remove();
        travelEl.remove();
      } catch {}
      toastEl.remove();
      scene.remove(poiRoots);
      rpgHud.remove();
      clearTimeout(toastTimer);
      lighting.shadowOn.value = 0;
      if (shadowPass) {
        shadowPass.target.depthTexture.dispose();
        shadowPass.target.dispose();
        shadowPass = null;
      }
      disposeStream();
      if (skyState)
        skyState.sky.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
        });
      renderer.dispose();
      renderer.domElement.remove();
    }
  };
}
