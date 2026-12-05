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
// (FOOT/JUMP/GRAVITY); the avatar mesh is a placeholder capsule.
import { CELL as GEN_CELL, MAX_SIZE } from './gen.js';
import { CHUNK_CELLS, LOAD_RADIUS, keyOf, chunkOf, selectChunks, sliceField, chunkArrays, pruneCache } from './chunks.js';
import { SCATTER_BUDGET, scatterChunk, buildRockVariants, buildScatterMesh } from './scatter.js';

const WALK = 60; // world units/s (CELL = 20, so ~3 cells/s)
const RUN = 140; // Shift sprint
const JUMP_VEL = 70; // shooter.js JUMP
const GRAVITY = 190; // shooter.js GRAVITY
const EYE_BACK = 95; // chase camera distance behind the avatar
const EYE_UP = 48; // chase camera height above the avatar
const CHUNK_BUILD_PER_FRAME = 2; // mesh build budget: no hitches while walking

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
async function buildReferenceSky(THREE, biome) {
  const status = [`map=${REFERENCE_MAPS[biome]}`];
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
    const map = await loadMap(REFERENCE_MAPS[biome]);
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
    return done({ sky, ticks, drawSky, name: env.name || REFERENCE_MAPS[biome], meshes: sky.children.length });
  } catch (e) {
    return done({ sky: null, ticks: [], drawSky: null, name: 'none', meshes: 0, reason: e.message });
  }
}

// Scatterable layer kinds per biome (subset of the biome's layer kinds;
// rocks read best on rock/ground, never on water/concrete pads).
const SCATTER_KINDS = { arid: [5, 2], snow: [5, 7, 3] };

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
  const { makePlanetTerrain, CELL } = await import('./gen.js');
  const { stepPlane } = await import('./move.js');
  if (CELL !== GEN_CELL) throw new Error('gen/terrain CELL mismatch');
  const { buildTerrain, buildWater, heightAt } = await import('../../game/terrain.js');
  const { surfaceAt, SURFACES } = await import('../../game/landsurface.js');

  const chunked = n > MAX_SIZE;
  const side = (n - 1) * CELL;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(biome === 'snow' ? 0x9db8cc : 0xd8b98a);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(side * 0.3, side * 0.2, side * 0.6);
  scene.add(sun);

  // Reference skydome + authored light rig (falls back to bg color offline).
  let skyState = null;
  try {
    skyState = await buildReferenceSky(THREE, biome);
  } catch (e) {
    console.warn('explore sky:', e.message);
  }
  // Authored skydome replaces the flat fallback color: with autoClear
  // off, three.js still paints scene.background over the sky pass.
  renderer.autoClear = false;
  if (skyState && skyState.sky) scene.background = null;

  // Height/surface facades: the global field (or single mesh terrain)
  // plugged into the engine queries, which only read documented fields.
  let queryH,
    queryS,
    terrain,
    streamStats = null;
  let disposeStream = () => {};

  if (!chunked) {
    const t = makePlanetTerrain(seed, { n, biome });
    terrain = t;
    const ground = await buildTerrain(t);
    scene.add(ground);
    if (t.water && t.water.on) scene.add(await buildWater(t));
    queryH = t;
    queryS = t;
  } else {
    const { resetLighting } = await import('../../model.js');
    const field = await ensureField(seed, n, biome);
    terrain = field;
    const facadeH = { size: field.size, heights: field.heights };
    const facadeS = { size: field.size, layers: field.layers, layerIndex: field.layerIndex, water: field.water };
    queryH = facadeH;
    queryS = facadeS;

    const { material, slot } = await buildSharedMaterial(buildTerrain, resetLighting, field);
    const gridChunks = Math.floor((n - 2) / CHUNK_CELLS) + 1;
    const loaded = new Map(); // key -> {root, lod, placements}
    let queue = [];
    let queueAt = { cx: -1, cy: -1 };
    const scatterGeoms = buildRockVariants(THREE, seed);
    const scatterMat = new THREE.MeshStandardMaterial({ color: biome === 'snow' ? 0xcfd8e3 : 0xb09372, roughness: 1 });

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
      const placements = scatterChunk(field, spec.cx, spec.cy, seed, { budget: SCATTER_BUDGET, kinds: SCATTER_KINDS[biome] || [5] });
      if (placements.length) root.add(buildScatterMesh(THREE, placements, scatterGeoms, scatterMat));
      scene.add(root);
      loaded.set(keyOf(spec.cx, spec.cy, spec.lod), { root, lod: spec.lod, placements: placements.length });
    };

    streamStats = { loaded, gridChunks, buildOne };
    disposeStream = () => {
      for (const [, entry] of loaded) disposeEntry(entry);
      loaded.clear();
      queue = [];
      for (const g of scatterGeoms) g.dispose();
      scatterMat.dispose();
      material.dispose();
    };
    // pruneCache lives in chunks.js; eviction disposal helper for the tick:
    streamStats.evict = wanted => {
      for (const [, entry] of pruneCache(loaded, wanted)) disposeEntry(entry);
    };
  }

  // Provisional avatar: a capsule standing on the terrain.
  // NOTE: this engine is Z-up (height lives in position.z), while
  // THREE.CapsuleGeometry grows along Y, so the geometry is baked onto Z.
  const avatarGeo = new THREE.CapsuleGeometry(8, 24, 4, 12);
  avatarGeo.rotateX(Math.PI / 2);
  const avatar = new THREE.Mesh(avatarGeo, new THREE.MeshStandardMaterial({ color: 0x4fd2ff, roughness: 0.6 }));
  scene.add(avatar);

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
  let vy = 0; // vertical velocity
  let yaw = Math.PI / 4,
    pitch = 0.32;
  const keys = new Set();
  const onKey = (down, e) => {
    if (e.code === 'Space') e.preventDefault();
    down ? keys.add(e.code) : keys.delete(e.code);
  };
  const kd = e => onKey(true, e),
    ku = e => onKey(false, e);
  addEventListener('keydown', kd);
  addEventListener('keyup', ku);
  const onMouse = e => {
    if (document.pointerLockElement !== renderer.domElement) return;
    yaw -= e.movementX * 0.0022; // shooter.js SENS
    pitch = Math.min(1.2, Math.max(-0.2, pitch + e.movementY * 0.0022));
  };
  addEventListener('mousemove', onMouse);
  const onClick = () => {
    if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock();
  };
  renderer.domElement.addEventListener('click', onClick);

  const hud = document.createElement('div');
  hud.style.cssText =
    'position:fixed;left:12px;top:12px;z-index:10;background:#020608cc;color:#d7f3ff;font:12px/1.6 monospace;padding:10px 12px;border-radius:8px;border:1px solid #4fd2ff33';
  hud.innerHTML = `<b>◆ explore</b> seed=${seed} biome=${biome} n=${n}${chunked ? ' (streamed)' : ''}${skyState && skyState.sky ? ` sky=${skyState.name} (${skyState.meshes})` : ` sky=fallback (${(skyState && skyState.reason) || 'failed'})`}<br><span></span><br><span class="stream"></span><span class="hint">click to look · WASD move · Shift run · Space jump</span>`;
  container.appendChild(hud);
  const hudLine = hud.querySelector('span');
  const hudStream = hud.querySelector('.stream');

  let frames = 0,
    fpsAt = performance.now(),
    fps = 0;
  let last = performance.now();
  let dead = false;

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

    // Camera-relative planar movement (same convention as shooter.js pilotStep).
    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN : WALK;
    const moved = stepPlane(pos.x, pos.y, yaw, fwd, strafe, speed, dt);
    pos.x = Math.min(side, Math.max(0, moved.x));
    pos.y = Math.min(side, Math.max(0, moved.y));

    // Gravity + ground clamp via the same query the battles use.
    const groundZ = heightAt(queryH, pos.x, pos.y);
    if (keys.has('Space') && pos.z <= groundZ + 0.5) vy = JUMP_VEL;
    vy -= GRAVITY * dt;
    pos.z = Math.max(groundZ, pos.z + vy * dt);
    if (pos.z === groundZ) vy = 0;

    avatar.position.set(pos.x, pos.y, pos.z + 20);
    avatar.rotation.z = yaw;

    camera.position.set(pos.x - Math.cos(yaw) * EYE_BACK, pos.y - Math.sin(yaw) * EYE_BACK, pos.z + EYE_UP + Math.sin(pitch) * EYE_BACK);
    camera.lookAt(pos.x, pos.y, pos.z + 24);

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

    const s = surfaceAt(queryS, pos.x, pos.y);
    hudLine.textContent = `x=${Math.round(pos.x)} y=${Math.round(pos.y)} z=${Math.round(pos.z)} surface=${SURFACES[s] ?? s} fps=${fps}`;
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

    // Authored skydome first (domes track the eye), then the world.
    renderer.clear();
    if (skyState && skyState.sky) {
      for (const f of skyState.ticks) f(dt);
      for (const d of skyState.sky.children) d.position.setFromMatrixPosition(camera.matrixWorld);
      skyState.drawSky(renderer, skyState.sky, camera);
      renderer.clearDepth();
    }
    renderer.render(scene, camera);
  };
  requestAnimationFrame(tick);

  return {
    terrain,
    get position() {
      return { ...pos };
    },
    dispose() {
      dead = true;
      removeEventListener('resize', onResize);
      removeEventListener('keydown', kd);
      removeEventListener('keyup', ku);
      removeEventListener('mousemove', onMouse);
      renderer.domElement.removeEventListener('click', onClick);
      hud.remove();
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
