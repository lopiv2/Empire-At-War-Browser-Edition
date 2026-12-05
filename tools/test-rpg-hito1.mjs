// HITO 1 — arquitectura de integración. Checks Node (sin navegador):
// superficie + comportamientos puros + ausencia de acoplamiento al núcleo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(pathToFileURL(f).href);
const pathToFileURL = f => new URL('file:///' + path.join(pub, f).replaceAll('\\', '/'));

const noCoreStatics = (name, src) => {
  const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.deepEqual(
    statics.filter(s => s.includes('game/') || s.includes('main.js')),
    [],
    `${name} must not statically import the core (use dynamic import()): ` + statics.join(',')
  );
};

// --- flags ---
{
  const src = read('js/rpg/flags.js');
  noCoreStatics('flags.js', src);
  const { isRpgEnabled, setRpgEnabled, RPG_PREFIX, RPG_FLAG } = await mod('js/rpg/flags.js');
  assert.equal(RPG_PREFIX, 'RPG_');
  assert.equal(RPG_FLAG, 'rpg');
  assert.equal(isRpgEnabled(), false, 'off in node (no location/flag)');
  assert.equal(setRpgEnabled(true), true);
}

// --- registry ---
{
  const src = read('js/rpg/registry.js');
  noCoreStatics('registry.js', src);
  const { registerRpgType, getRpgType, hasRpgType, listRpgTypes, isRpgType, clearRpgTypes } = await mod('js/rpg/registry.js');
  assert.throws(() => registerRpgType('TIE', {}), /RPG_/);
  const a = registerRpgType('RPG_TEST', { v: 1 });
  assert.equal(registerRpgType('RPG_TEST', { v: 1 }), a, 'idempotent');
  assert.throws(() => registerRpgType('RPG_TEST', { v: 2 }), /another def/);
  assert.ok(getRpgType('rpg_test'), 'case-insensitive');
  assert.ok(hasRpgType('RPG_TEST'));
  assert.ok(listRpgTypes().includes('RPG_TEST'));
  assert.ok(isRpgType('RPG_X') && !isRpgType('EV_X'));
  clearRpgTypes();
  assert.deepEqual(listRpgTypes(), []);
}

// --- events ---
{
  const src = read('js/rpg/events.js');
  noCoreStatics('events.js', src);
  const { on, off, recent, clearLog, attachProbes, EVENTS } = await mod('js/rpg/events.js');
  assert.deepEqual(EVENTS, ['orbit', 'production', 'credit', 'warn']);
  assert.throws(() => on('nope', () => {}), /unknown/);
  clearLog();
  let got = 0;
  const handler = () => got++;
  const drop = on('credit', handler);
  assert.equal(typeof drop, 'function');
  // emit indirectly: attach probes without game logs a warn
  const detach = attachProbes(null);
  assert.ok(
    recent(5).some(e => e.evt === 'warn'),
    'honest warn without game'
  );
  detach();
  off('credit', handler);
  assert.equal(typeof attachProbes(null), 'function');
}

// --- adapters: superficie + honestos sin juego ---
for (const [file, fns] of [
  ['js/rpg/galaxy-adapter.js', ['isGalacticGame', 'describeGalaxy', 'listPlanets', 'getPlanet', 'describeSnapshot']],
  ['js/rpg/terrain-adapter.js', ['hasTerrain', 'describeTerrain', 'queryHeight', 'querySurface']],
  ['js/rpg/save-adapter.js', ['describeSaveSupport', 'validateSnapshotShape', 'snapshotSummary']]
]) {
  const src = read(file);
  noCoreStatics(file, src);
  const m = await mod(file);
  for (const fn of fns) assert.equal(typeof m[fn], 'function', `${file} exports ${fn}`);
}
{
  const g = await mod('js/rpg/galaxy-adapter.js');
  assert.equal(g.isGalacticGame(null), false);
  assert.equal(g.describeGalaxy(null).ok, false);
  assert.equal(g.listPlanets(null).ok, false);
  assert.equal(g.getPlanet(null).ok, false);
  const t = await mod('js/rpg/terrain-adapter.js');
  assert.equal(t.hasTerrain(null), false);
  assert.equal(t.describeTerrain(null).ok, false);
  const s = await mod('js/rpg/save-adapter.js');
  assert.equal(s.validateSnapshotShape(null).ok, false);
  assert.equal(s.validateSnapshotShape({ version: 2, mode: 'galactic' }).ok, true);
  assert.equal(s.validateSnapshotShape({ version: 2, mode: 'nope' }).ok, false);
}

// --- rpg.html probe page ---
{
  const html = read('rpg.html');
  assert.ok(html.includes('js/rpg/flags.js'), 'rpg.html uses flags');
  assert.ok(html.includes('probe'), 'rpg.html supports ?probe');
  assert.ok(html.includes('play.html?mode=land'), 'rpg.html links land test');
}

console.log('ok test-rpg-hito1.mjs');
