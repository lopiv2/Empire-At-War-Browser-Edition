// HITO 2 - standalone explore prototype.
//
// Renders a generated terrain (gen.js) with the untouched engine material
// pipeline (buildTerrain) and walks it with a provisional third-person
// avatar. This proves the generated data is engine-compatible (geometry,
// materials, heightAt/surfaceAt queries) without dragging the full land
// battle sim (LandWorld/Shooter need factions, units and HUD: HITO 3).
// Shooter integration (combat, abilities) stays out on purpose.
//
// Third-person tuning (speeds, jump, gravity) mirrors shooter.js constants
// (FOOT/JUMP/GRAVITY); the avatar mesh is a placeholder capsule.
import { CELL as GEN_CELL } from './gen.js';

const WALK = 60; // world units/s (CELL = 20, so ~3 cells/s)
const RUN = 140; // Shift sprint
const JUMP_VEL = 70; // shooter.js JUMP
const GRAVITY = 190; // shooter.js GRAVITY
const EYE_BACK = 95; // chase camera distance behind the avatar
const EYE_UP = 48; // chase camera height above the avatar

/**
 * Builds and runs the explore scene inside `container`.
 * @returns {{terrain: object, dispose: () => void}} live handles.
 */
export async function createExploreWorld({ seed = 1, biome = 'arid', n = 96, container = document.body } = {}) {
  const THREE = await import('three');
  const { makePlanetTerrain, CELL } = await import('./gen.js');
  if (CELL !== GEN_CELL) throw new Error('gen/terrain CELL mismatch');
  const { buildTerrain, buildWater, heightAt } = await import('../../game/terrain.js');
  const { surfaceAt, SURFACES } = await import('../../game/landsurface.js');

  const t = makePlanetTerrain(seed, { n, biome });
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

  const ground = await buildTerrain(t);
  scene.add(ground);
  if (t.water && t.water.on) scene.add(await buildWater(t));

  // Provisional avatar: a capsule standing on the terrain.
  // NOTE: this engine is Z-up (height lives in position.z), while
  // THREE.CapsuleGeometry grows along Y, so the geometry is baked onto Z.
  const avatarGeo = new THREE.CapsuleGeometry(8, 24, 4, 12);
  avatarGeo.rotateX(Math.PI / 2);
  const avatar = new THREE.Mesh(
    avatarGeo,
    new THREE.MeshStandardMaterial({ color: 0x4fd2ff, roughness: 0.6 })
  );
  scene.add(avatar);

  const camera = new THREE.PerspectiveCamera(70, 1, 1, side * 6);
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
  const pos = { x: spawn.x, y: spawn.y, z: heightAt(t, spawn.x, spawn.y) };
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
  hud.innerHTML = `<b>◆ explore</b> seed=${seed} biome=${biome} n=${n}<br><span></span><br><span class="hint">click to look · WASD move · Shift run · Space jump</span>`;
  container.appendChild(hud);
  const hudLine = hud.querySelector('span');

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

    // Camera-relative planar movement.
    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN : WALK;
    const fx = Math.cos(yaw),
      fy = Math.sin(yaw);
    pos.x += (fx * fwd - fy * strafe) * speed * dt;
    pos.y += (fy * fwd + fx * strafe) * speed * dt;
    pos.x = Math.min(side, Math.max(0, pos.x));
    pos.y = Math.min(side, Math.max(0, pos.y));

    // Gravity + ground clamp via the same query the battles use.
    const groundZ = heightAt(t, pos.x, pos.y);
    if (keys.has('Space') && pos.z <= groundZ + 0.5) vy = JUMP_VEL;
    vy -= GRAVITY * dt;
    pos.z = Math.max(groundZ, pos.z + vy * dt);
    if (pos.z === groundZ) vy = 0;

    avatar.position.set(pos.x, pos.y, pos.z + 20);
    avatar.rotation.z = yaw;

    camera.position.set(pos.x - Math.cos(yaw) * EYE_BACK, pos.y - Math.sin(yaw) * EYE_BACK, pos.z + EYE_UP + Math.sin(pitch) * EYE_BACK);
    camera.lookAt(pos.x, pos.y, pos.z + 24);

    const s = surfaceAt(t, pos.x, pos.y);
    hudLine.textContent = `x=${Math.round(pos.x)} y=${Math.round(pos.y)} z=${Math.round(pos.z)} surface=${SURFACES[s] ?? s} fps=${fps}`;

    renderer.render(scene, camera);
  };
  requestAnimationFrame(tick);

  return {
    terrain: t,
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
      renderer.dispose();
      renderer.domElement.remove();
    }
  };
}
