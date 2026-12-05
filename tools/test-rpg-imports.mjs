// Guards the classic rpg/ pitfall: relative imports must resolve to real
// files (../../game/... from planet-explore/, ../... from rpg/). Static
// imports into the core stay forbidden (lazy dynamic imports only).
// Runs in Node (static, no browser needed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const rpg = path.join(root, 'js', 'rpg');

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name.endsWith('.js')) files.push(f);
  }
})(rpg);

const rel = f => path.relative(root, f).replaceAll('\\', '/');
let checked = 0;
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const dir = path.dirname(file);
  for (const m of src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const target = path.join(dir, spec);
    assert.ok(fs.existsSync(target), `${rel(file)} static import resolves: ${spec}`);
    assert.ok(!spec.includes('game/') && !spec.includes('main.js'), `${rel(file)} must not statically import the core: ${spec}`);
  }
  for (const m of src.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const target = path.join(dir, m[1]);
    assert.ok(fs.existsSync(target), `${rel(file)} dynamic import resolves: ${m[1]}`);
    checked++;
  }
}
assert.ok(checked > 10, `expected many dynamic imports, checked ${checked}`);
console.log(`ok test-rpg-imports.mjs (${files.length} files, ${checked} dynamic imports)`);
