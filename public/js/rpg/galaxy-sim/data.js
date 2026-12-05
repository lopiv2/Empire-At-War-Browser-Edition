// HITO 6 - galaxy data from the real game files.
//
// Planets (credit value, map position, terrain, bases) come from
// Data/XML/Planets.xml; factions from Data/XML/Factions.xml. Parsed with the
// browser DOM (tiny local parser: no dependency on the engine load path,
// which pulls the whole unit database). Throws an honest error without game
// data instead of inventing a galaxy.
const PLANETS_URL = 'Data/XML/Planets.xml';
const FACTIONS_URL = 'Data/XML/Factions.xml';

function planetEntries(doc) {
  const out = [];
  for (const el of doc.getElementsByTagName('Planet')) {
    const name = el.getAttribute('Name');
    if (!name || /ART_MODEL|BACKGROUND/i.test(name)) continue;
    const text = tag => el.getElementsByTagName(tag)[0]?.textContent.trim() ?? '';
    const credit = parseInt(text('Planet_Credit_Value') || '0', 10);
    const show = text('Show_Name').toLowerCase();
    if (!credit && show !== 'yes') continue; // skip backdrop/art props
    const pos = (text('Galactic_Position') || '0,0,0').split(',').map(Number);
    out.push({
      id: name,
      name: name.replace(/_/g, ' '),
      credit: Number.isFinite(credit) ? credit : 0,
      x: pos[0] || 0,
      y: pos[1] || 0,
      terrain: text('Terrain') || 'Unknown',
      groundBase: parseInt(text('Max_Ground_Base') || '0', 10) || 0,
      spaceBase: parseInt(text('Max_Space_Base') || '0', 10) || 0
    });
  }
  return out;
}

function factionNames(doc) {
  const out = [];
  for (const el of doc.getElementsByTagName('Faction')) {
    const name = el.getAttribute('Name');
    if (name && !/DUMMY|NEUTRAL/i.test(name)) out.push(name);
  }
  // Deterministic order: the three playable campaigns first when present.
  const first = ['Empire', 'Rebel', 'Underworld'];
  return [...first.filter(f => out.includes(f)), ...out.filter(f => !first.includes(f))];
}

/**
 * Loads the playable galaxy skeleton from the player's own game copy.
 * Uses the engine's own fetchText (overlay/pack/language/mod aware) and
 * its windows-1252 decoding: the game XML is not UTF-8.
 * @returns {{planets: object[], factions: string[]}}
 */
export async function loadGalaxyData() {
  if (typeof DOMParser === 'undefined') throw new Error('galaxy data needs a browser DOM');
  const { fetchText } = await import('../../vfs.js');
  const [planetsXml, factionsXml] = await Promise.all([fetchText(PLANETS_URL), fetchText(FACTIONS_URL)]);
  if (!planetsXml) throw new Error(`game data missing: ${PLANETS_URL} (mount the game with SWR_GAME)`);
  if (!factionsXml) throw new Error(`game data missing: ${FACTIONS_URL} (mount the game with SWR_GAME)`);
  const parser = new DOMParser();
  const parse = (txt, what) => {
    const doc = parser.parseFromString(txt, 'text/xml');
    const err = doc.querySelector('parsererror');
    if (err) throw new Error(`unparseable game data: ${what}: ${err.textContent.slice(0, 160)}`);
    return doc;
  };
  const planets = planetEntries(parse(planetsXml, PLANETS_URL));
  const factions = factionNames(parse(factionsXml, FACTIONS_URL));
  if (!planets.length) throw new Error('no planets found in game data');
  if (!factions.length) throw new Error('no factions found in game data');
  return { planets, factions };
}

/** Classic starting rivalries for the demo: Empire vs Rebel at war. */
export function initialRivalries(factions) {
  const pairs = [];
  if (factions.includes('Empire') && factions.includes('Rebel')) pairs.push(['Empire', 'Rebel']);
  return pairs;
}
