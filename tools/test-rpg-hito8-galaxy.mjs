// FASE 3 — character creation: 15 facciones en tarjetas + caza + confirmación.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const read = f => fs.readFileSync(path.join(pub, f), 'utf8');
const mod = f => import(new URL('file:///' + path.join(pub, f).replaceAll('\\', '/')).href);

const noCoreStatics = (name, src) => {
  const statics = [...src.matchAll(/^\s+import\s+.*?from\s*['"]([^'"]+)['"]/gm)].map(m => m[1]);
  assert.ok(
    statics.every(s => !s.includes('game/') && s.startsWith('.')),
    `${name} stays decoupled: ` + statics.join(',')
  );
};
for (const f of ['professions.js', 'creation.js']) noCoreStatics(f, read('js/rpg/rpg-core/' + f));

const { PROFESSIONS, professionOf, applyProfession } = await mod('js/rpg/rpg-core/professions.js');
const creation = await mod('js/rpg/rpg-core/creation.js');
const player = await mod('js/rpg/rpg-core/player.js');
const persist = await mod('js/rpg/rpg-core/persist.js');
const factions = await mod('js/rpg/factions.js');
const { validateCreation, buildRpgStart, CREATION_FACTIONS, START_WORLD } = creation;

// --- professions: real bonuses on a fresh pilot ---
{
  assert.deepEqual(PROFESSIONS.map(p => p.id), ['SCOUT', 'MERCENARY', 'TRADER']);
  const scout = player.createPlayer({});
  const r1 = applyProfession(scout, 'scout', {});
  assert.equal(scout.maxEnergy, 130, 'scout energy bonus applies');
  assert.equal(scout.energy, 130);
  assert.equal(r1.id, 'SCOUT');
  const merc = player.createPlayer({});
  applyProfession(merc, 'MERCENARY', {});
  assert.equal(merc.maxHealth, 130, 'mercenary health bonus applies');
  const trader = player.createPlayer({});
  const reps = {};
  applyProfession(trader, 'TRADER', reps);
  assert.equal(trader.credits, 300, 'trader starts rich');
  assert.equal(reps.SETTLERS, 10, 'trader starts liked');
  assert.throws(() => applyProfession(player.createPlayer({}), 'JEDI', {}), 'unknown profession rejected');
  assert.ok(professionOf('trader'), 'case-insensitive lookup');
}

// --- validation: 15 factions from the catalog, legacy alias kept ---
{
  assert.equal(CREATION_FACTIONS.length, 15, 'fifteen selectable factions');
  const good = { name: 'Vex', faction: 'Rebel', profession: 'SCOUT', ship: 'X-WING' };
  assert.equal(validateCreation(good).ok, true);
  assert.equal(validateCreation({ ...good, name: '  ' }).ok, false, 'pilot needs a name');
  assert.equal(validateCreation({ ...good, faction: 'Hutt' }).ok, true, 'syndicates are selectable');
  assert.equal(validateCreation({ ...good, faction: 'Partisans' }).ok, true, 'insurgents are selectable');
  assert.equal(validateCreation({ ...good, faction: 'NOPE' }).ok, false, 'unknown factions rejected');
  assert.equal(validateCreation({ ...good, profession: 'JEDI' }).ok, false, 'professions are closed');
  assert.equal(validateCreation({ ...good, ship: '' }).ok, false, 'fighter is required');
  assert.throws(() => buildRpgStart({ ...good, faction: 'NOPE' }), 'bad combo never builds');
}

// --- independent colonists: legacy Settlers -> Independent, flying Rebel surplus ---
{
  const good = { name: 'Ash', faction: 'Settlers', profession: 'SCOUT', ship: 'X-WING' };
  assert.equal(validateCreation(good).ok, true, 'settlers alias still valid');
  const s = buildRpgStart(good);
  assert.equal(s.flags.faction, 'Independent', 'legacy canonicalizes');
  assert.equal(s.reputations.SETTLERS, 25, 'colonists start trusted');
  assert.equal(s.flags.factionCatalogVersion, 1);
  assert.equal(s.properties[0].type, 'X-WING', 'surplus wing stored as the deed');
  const bad = persist.validateRpgSave({ version: 1, ...s });
  assert.ok(bad.ok, 'settler output passes the real save validator');
  // Trader stacks with the faction bonus, like every other combo.
  const t = buildRpgStart({ ...good, profession: 'TRADER' });
  assert.equal(t.reputations.SETTLERS, 35, 'faction + profession rep stacks');
  assert.equal(t.player.credits, 300, 'trader credits still apply');
}

// --- syndicate: selectable and persisted with canonical id ---
{
  const s = buildRpgStart({ name: 'Vex', faction: 'Hutt', profession: 'MERCENARY', ship: 'SKIPRAY' });
  assert.equal(s.flags.faction, 'Hutt');
  assert.equal(s.flags.factionCatalogVersion, 1);
  assert.ok(persist.validateRpgSave({ version: 1, ...s }).ok);
}

// --- buildRpgStart: valid explore-save payload with the ship as a deed ---
{
  const s = buildRpgStart({ name: 'Vex', faction: 'Empire', profession: 'MERCENARY', ship: 'TIE_FIGHTER' });
  assert.equal(s.seed, START_WORLD.seed);
  assert.equal(s.biome, START_WORLD.biome);
  assert.equal(s.player.name, 'Vex');
  assert.equal(s.player.maxHealth, 130, 'profession flowed into the pilot');
  assert.equal(s.flags.faction, 'Empire');
  assert.equal(s.flags.profession, 'MERCENARY');
  assert.equal(s.flags.ship, 'TIE_FIGHTER');
  assert.equal(s.properties.length, 1, 'starter fighter stored');
  assert.equal(s.properties[0].kind, 'ship');
  assert.equal(s.properties[0].type, 'TIE_FIGHTER');
  assert.deepEqual(s.inventory, { items: {} });
  assert.deepEqual(s.collected, []);
  assert.deepEqual(s.missions, { active: [], done: [] });
  const bad = persist.validateRpgSave({ version: 1, ...s });
  assert.ok(bad.ok, 'creation output passes the real save validator');
}

// --- world.js picks the creation up (tint + sheet), menu offers Galaxy mode ---
{
  const src = read('js/rpg/planet-explore/world.js');
  for (const token of ['FACTION_TINTS', 'flags.faction', 'flags.profession']) assert.ok(src.includes(token), `world.js honors creation (${token})`);
  for (const token of ['Hutt: 0x', 'Partisans: 0x', 'Independent: 0x']) assert.ok(src.includes(token), `world.js tints the 15 (${token})`);
  for (const token of ['rpgMenu', 'openMenu', 'closeMenu', 'Main menu', 'play.html']) assert.ok(src.includes(token), `world.js has the ingame menu (${token})`);
  const front = read('js/game/frontend.js');
  assert.ok(front.includes('IDC_GALAXY_BUTTON') && front.includes('Galaxy mode'), 'single-player menu has the Galaxy button');
  const main = read('js/main.js');
  assert.ok(main.includes('galaxy-create.js'), 'menu opens the creation overlay');
  const overlay = read('js/rpg/galaxy-create.js');
  for (const token of ['listStarterWings', 'gc-card', 'gc-detail', 'engineShipFactionOf', 'factions.js', 'Siguiente', 'Confirmación', 'galaxy-seed']) assert.ok(overlay.includes(token), `overlay is the Fase 3 wizard (${token})`);
  assert.ok(factions.getFaction('Independent') && factions.resolveFactionId('Settlers') === 'Independent', 'colonists path kept via alias');
  assert.ok(factions.FACTIONS.length === 15, 'catalog wired to creation');
}

console.log('ok test-rpg-hito8-galaxy.mjs');
