// Humo de sintaxis: todo el JS RPG + el visor deben parsear.
// (Un --check roto dejó rpg.html?galaxy=3d en negro: el import fallaba.)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../public', 'js');

const files = ['game/galaxymap.js'];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (path.basename(f) !== 'game') walk(f); }
    else if (e.name.endsWith('.js')) files.push(path.relative(root, f).replaceAll('\\', '/'));
  }
})(path.join(root, 'rpg'));

assert.ok(files.length > 20, `suficientes ficheros para vigilar (${files.length})`);
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'pipe' });
  } catch (e) {
    assert.fail(`${f} no parsea:\n${String(e.stderr || e.stdout || e.message).slice(0, 800)}`);
  }
}

console.log(`ok test-rpg-syntax.mjs (${files.length} files)`);
