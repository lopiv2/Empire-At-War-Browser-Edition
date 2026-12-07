// Fase 2 — catálogo de 15 facciones: IDs únicos, enums y referencias.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const src = read('js/rpg/factions.js');
const statics = [...src.matchAll(/^\s*import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
assert.ok(statics.every(s => !s.includes('game/') && s.startsWith('.') || statics.length === 0), 'factions.js stays decoupled: ' + statics.join(','));

const f = await mod('js/rpg/factions.js');
assert.equal(f.FACTION_CATALOG_VERSION, 1);
assert.equal(f.FACTIONS.length, 15, '15 factions');
assert.deepEqual(f.factionIds().length, 15);

const v = f.validateFactions();
assert.ok(v.ok, 'catalog validates: ' + (v.reason || 'ok'));

// IDs únicos case-insensitive
const ups = f.factionIds().map(s => s.toUpperCase());
assert.equal(new Set(ups).size, 15, 'unique ids');

// Reparto 3/5/5/2
assert.equal(f.factionsByCategory('great').length, 3);
assert.equal(f.factionsByCategory('regional').length, 5);
assert.equal(f.factionsByCategory('syndicate').length, 5);
assert.equal(f.factionsByCategory('insurgent').length, 2);

// Engine refs solo a facciones reales
for (const fac of f.FACTIONS) {
  assert.ok(['Empire', 'Rebel', 'Underworld', 'Neutral'].includes(fac.engineRef.faction), `${fac.id} engine faction`);
  assert.ok(['Empire', 'Rebel', 'Underworld'].includes(fac.engineRef.shipFaction), `${fac.id} ship faction`);
  assert.ok(f.engineFactionOf(fac.id), `${fac.id} bridge`);
}

// Territorios honestos: sin planetas inventados
for (const fac of f.FACTIONS) assert.ok(Array.isArray(fac.territories.planets), `${fac.id} planets array`);
const withPlanets = f.FACTIONS.filter(x => x.territories.planets.length);
assert.equal(withPlanets.length, 0, 'no invented planet ownership: ' + withPlanets.map(x => x.id).join(','));

// Legacy Settlers no rompe
assert.equal(f.resolveFactionId('Settlers'), 'Independent');
assert.equal(f.getFaction('Settlers').id, 'Independent');
assert.equal(f.getFaction('empire').id, 'Empire');
assert.equal(f.playableFactions().length, 15);

// Relaciones apuntan a IDs conocidos
for (const fac of f.FACTIONS)
  for (const r of [...fac.relations.allies, ...fac.relations.enemies])
    assert.ok(f.getFaction(r), `${fac.id} -> ${r} exists`);

console.log('ok test-rpg-factions.mjs');
