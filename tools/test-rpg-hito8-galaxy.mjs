// HITO 8 slice 3 (Galaxy mode) - character creation: faction + profession + fighter.
//
// Professions apply real bonuses to a fresh pilot; buildRpgStart assembles a
// valid explore-save payload (ships as deeds, identity in flags); the menu
// overlay only renders real game data and navigates.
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

// --- validation: honest errors, no invented combos ---
{
  const good = { name: 'Vex', faction: 'Rebel', profession: 'SCOUT', ship: 'X-WING' };
  assert.equal(validateCreation(good).ok, true);
  assert.equal(validateCreation({ ...good, name: '  ' }).ok, false, 'pilot needs a name');
  assert.equal(validateCreation({ ...good, faction: 'Hutt' }).ok, false, 'factions are closed');
  assert.equal(validateCreation({ ...good, profession: 'JEDI' }).ok, false, 'professions are closed');
  assert.equal(validateCreation({ ...good, ship: '' }).ok, false, 'fighter is required');
  assert.throws(() => buildRpgStart({ ...good, faction: 'Hutt' }), 'bad combo never builds');
}

// --- independent colonists: trusted by the Post, flying Rebel surplus ---
{
  const good = { name: 'Ash', faction: 'Settlers', profession: 'SCOUT', ship: 'X-WING' };
  assert.equal(validateCreation(good).ok, true, 'settlers are a valid faction');
  const s = buildRpgStart(good);
  assert.equal(s.reputations.SETTLERS, 25, 'colonists start trusted');
  assert.deepEqual(s.flags, { faction: 'Settlers', profession: 'SCOUT', ship: 'X-WING' });
  assert.equal(s.properties[0].type, 'X-WING', 'surplus wing stored as the deed');
  const bad = persist.validateRpgSave({ version: 1, ...s });
  assert.ok(bad.ok, 'settler output passes the real save validator');
  // Trader stacks with the faction bonus, like every other combo.
  const t = buildRpgStart({ ...good, profession: 'TRADER' });
  assert.equal(t.reputations.SETTLERS, 35, 'faction + profession rep stacks');
  assert.equal(t.player.credits, 300, 'trader credits still apply');
}

// --- buildRpgStart: valid explore-save payload with the ship as a deed ---
{
  const s = buildRpgStart({ name: 'Vex', faction: 'Empire', profession: 'MERCENARY', ship: 'TIE_FIGHTER' });
  assert.equal(s.seed, START_WORLD.seed);
  assert.equal(s.biome, START_WORLD.biome);
  assert.equal(s.player.name, 'Vex');
  assert.equal(s.player.maxHealth, 130, 'profession flowed into the pilot');
  assert.deepEqual(s.flags, { faction: 'Empire', profession: 'MERCENARY', ship: 'TIE_FIGHTER' });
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
  for (const token of ['rpgMenu', 'openMenu', 'closeMenu', 'Main menu', 'play.html']) assert.ok(src.includes(token), `world.js has the ingame menu (${token})`);
  const front = read('js/game/frontend.js');
  assert.ok(front.includes('IDC_GALAXY_BUTTON') && front.includes('Galaxy mode'), 'single-player menu has the Galaxy button');
  const main = read('js/main.js');
  assert.ok(main.includes('galaxy-create.js'), 'menu opens the creation overlay');
  assert.ok(read('js/rpg/galaxy-create.js').includes('listStarterWings'), 'overlay queries real wings');
  assert.ok(read('js/rpg/galaxy-create.js').includes('Settlers'), 'colonists always available');
  assert.ok(read('js/rpg/planet-explore/world.js').includes('Settlers: 0x6fdc73'), 'settler tint in explore');
  assert.ok(CREATION_FACTIONS.join() === 'Empire,Rebel,Underworld,Settlers', 'three launch factions + colonists');
}

console.log('ok test-rpg-hito8-galaxy.mjs');
