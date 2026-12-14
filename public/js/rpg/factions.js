// FASE 2 — Centralized RPG faction catalog (15 options).
//
// Single source for faction selection in character creation.
// Engine-agnostic (no `game/*`, no DOM): pure and Node-testable.
// Simulation, UI and saves import from here; never the other way round.
//
// Honesty rules (Phase 1 audit):
// - Only Empire/Rebel/Underworld exist as playable factions in
//   Data/XML/Factions.xml. The rest have NO Starting_Forces nor own ships.
// - So each entry carries `engineRef` (tactical bridge) and empty
//   `territories` except for a documented note: no capitals or planets invented.
// - `Settlers` (current creation) is not one of the 15: kept as a legacy
//   alias to `Independent` so old saves don't break (Phase 5).

export const FACTION_CATALOG_VERSION = 1;

export const CATEGORIES = {
  great: { id: 'great', label: 'Great power', desc: 'Galactic state with fleets, planets and formal warfare.' },
  regional: { id: 'regional', label: 'Regional / independent power', desc: 'Limited territorial control, no galactic reach.' },
  syndicate: { id: 'syndicate', label: 'Criminal syndicate', desc: 'Networks, bases and routes. Not a sovereign state.' },
  insurgent: { id: 'insurgent', label: 'Insurgent organization', desc: 'Cells, bases and influence. Holds no whole planets.' }
};

export const CONTINUITIES = ['canon', 'legends', 'mixed'];
export const ERA_STATUSES = ['active', 'regional', 'limited', 'secondary'];
export const LORE_STATUSES = ['documented', 'limited', 'gameplay'];
export const TERRITORY_MODES = ['planet', 'network', 'base', 'influence'];

const cap = (over = {}) => ({
  canOwnPlanets: false,
  canOwnBases: false,
  canHaveFleets: false,
  canTrade: false,
  canDeclareWar: false,
  canBePlayable: true,
  territoryMode: 'influence',
  ...over
});

// engineRef.faction/shipFaction only allows real game factions.
// shipFaction is used as fallback in listStarterWings() when a faction
// has no own wings in the data (the 12 new ones return []).
// faction will be used in Phase 4/6 as tactical side (Team 0/1/wild), never as
// a political substitute in the sim.
export const FACTIONS = [
  // ---- Great powers (3) ----
  {
    id: 'Empire',
    name: 'Galactic Empire',
    shortName: 'Empire',
    description: 'Authoritarian regime controlling most of the known galaxy. Tarkin Doctrine: order through military superiority and fear.',
    category: 'great',
    continuity: 'canon',
    eraStatus: 'active',
    eraNote: 'Dominant power during the Empire at War era.',
    loreStatus: 'documented',
    loreNote: 'Original playable faction (Factions.xml:Empire). Territories from campaign Starting_Forces, not hardcoded here.',
    color: '#4f8fd0',
    emblem: null,
    image: null,
    politics: 'Centralized, hierarchical, militarist.',
    military: 'Heavy fleets, numerical superiority and battle stations.',
    economy: 'Galaxy-scale fiscal and industrial economy.',
    diplomacy: 'Coercion and ultimatums; never negotiates as equals.',
    aiProfile: 'Expansionist: masses fleets on the border and declares formal wars.',
    territories: { planets: [], zones: [], note: 'Dynamic: planets with Empire owner in the sim. No fixed list to avoid inventing canon.' },
    homeHint: null,
    engineRef: { faction: 'Empire', shipFaction: 'Empire', reason: 'Original game faction.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: ['Rebel', 'Partisans'], reputation: { REBEL: -50, UNDERWORLD: -25 } }
  },
  {
    id: 'Rebel',
    name: 'Rebel Alliance',
    shortName: 'Rebels',
    description: 'Decentralized alliance of cells fighting to restore the Republic. Asymmetric warfare and popular support.',
    category: 'great',
    continuity: 'canon',
    eraStatus: 'active',
    eraNote: 'At open war with the Empire during the game era.',
    loreStatus: 'documented',
    loreNote: 'Original playable faction (Factions.xml:Rebel).',
    color: '#e0352b',
    emblem: null,
    image: null,
    politics: 'Decentralized democratic coalition.',
    military: 'Multi-role fighters, raids and mobility.',
    economy: 'Clandestine support and foreign aid; weak fiscal base.',
    diplomacy: 'Alliances with sympathetic independents and insurgents.',
    aiProfile: 'Guerrilla: raids weak targets, avoids strongholds.',
    territories: { planets: [], zones: [], note: 'Dynamic from the sim. No fixed capitals here.' },
    homeHint: null,
    engineRef: { faction: 'Rebel', shipFaction: 'Rebel', reason: 'Original game faction.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: ['Partisans'], enemies: ['Empire'], reputation: { EMPIRE: -50 } }
  },
  {
    id: 'Underworld',
    name: 'Zann Consortium',
    shortName: 'Zann',
    description: 'Tyber Zann criminal consortium. Corruption, black market and pirate fleets. Operates between Empire and Rebellion.',
    category: 'great',
    continuity: 'legends',
    eraStatus: 'active',
    eraNote: 'Third playable Forces of Corruption campaign; active in this era.',
    loreStatus: 'documented',
    loreNote: 'Original playable faction as Underworld (Factions.xml:Underworld). Benefits_From_Corruption.',
    color: '#ffb13d',
    emblem: null,
    image: null,
    politics: 'Criminal warlord rule with paramilitary structure.',
    military: 'Agile fleets, planetary corruption before invasion.',
    economy: 'Corruption, credit siphoning, black market and piracy.',
    diplomacy: 'Opportunistic: bribes and betrays as profitable.',
    aiProfile: 'Parasite: corrupts rich planets, avoids prolonged open war.',
    territories: { planets: [], zones: [], note: 'Dynamic. Uses politicalOwner/corruptionOwner from the engine when available.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Underworld IS the Zann Consortium in FoC.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: { EMPIRE: -10, REBEL: -10 } }
  },
  // ---- Independent and regional powers (5) ----
  {
    id: 'CorporateSector',
    name: 'Corporate Sector Authority',
    shortName: 'CSA',
    description: 'Corporate authority running the Corporate Sector with Imperial autonomy. Private security and commercial pragmatism.',
    category: 'regional',
    continuity: 'legends',
    eraStatus: 'regional',
    eraNote: 'Autonomous regional power; no galactic belligerent in this era.',
    loreStatus: 'limited',
    loreNote: 'No playable faction in Factions.xml. No fixed planets: the campaign map rules.',
    color: '#9db8c7',
    emblem: null,
    image: null,
    politics: 'Authoritarian corporate board.',
    military: 'Defensive security forces (Espos), no galactic assault fleets.',
    economy: 'Regional trade and heavy industry.',
    diplomacy: 'Armed neutrality and contracts with whoever pays.',
    aiProfile: 'Defensive: holds territory, trades, avoids wars.',
    territories: { planets: [], zones: ['Corporate Sector (zone of influence, no fixed planets)'], note: 'Nominal zone; the sim/campaign decides actual planets.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Underworld', reason: 'No own data; mercenary ships as fallback, Neutral side in tactics.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Hapes',
    name: 'Hapes Consortium',
    shortName: 'Hapes',
    description: 'Isolationist matriarchy of the Hapes Cluster. Own fleet and little outside contact in this era.',
    category: 'regional',
    continuity: 'legends',
    eraStatus: 'regional',
    eraNote: 'Isolated during the Galactic Civil War; limited presence outside the Cluster.',
    loreStatus: 'limited',
    loreNote: 'No faction in the game. No Cluster worlds fixed to avoid inventing the map.',
    color: '#b98cff',
    emblem: null,
    image: null,
    politics: 'Closed matriarchal monarchy.',
    military: 'Defensive Hapan fleet (limited outside its space).',
    economy: 'Autarkic with luxury and selective trade.',
    diplomacy: 'Isolationism; occasional contacts.',
    aiProfile: 'Isolationist: does not expand, defends its zone.',
    territories: { planets: [], zones: ['Hapes Cluster (nominal influence)'], note: 'No game planets assigned.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Rebel', reason: 'Rebel fallback for defensive/sympathetic profile; Neutral side.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Chiss',
    name: 'Chiss Ascendancy',
    shortName: 'Chiss',
    description: 'Chiss Ascendancy of the Unknown Regions. Extreme discipline and no aggression except under direct threat.',
    category: 'regional',
    continuity: 'mixed',
    eraStatus: 'regional',
    eraNote: 'Unknown Regions power; minimal presence in the known galaxy in this era.',
    loreStatus: 'limited',
    loreNote: 'Thrawn is canon; the Ascendancy as a state is mostly Legends. No faction in the game.',
    color: '#2bd9c7',
    emblem: null,
    image: null,
    politics: 'House oligarchy, preemptive non-aggression doctrine.',
    military: 'Small forces, advanced technology and discipline.',
    economy: 'Self-sufficient; minimal foreign trade.',
    diplomacy: 'Non-interventionist; occasional defensive pacts.',
    aiProfile: 'Containment: only answers border aggression.',
    territories: { planets: [], zones: ['Unknown Regions (off the playable map)'], note: 'No planetary representation on the campaign map.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Empire', reason: 'Disciplined profile; Imperial fighter fallback, Neutral side.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: false, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Mandalorian',
    name: 'Mandalorian Clans',
    shortName: 'Mandalore',
    description: 'Fragmented Mandalorian clans: warrior culture with no unified state in this era. Mercenaries and divided loyalties.',
    category: 'regional',
    continuity: 'canon',
    eraStatus: 'regional',
    eraNote: 'Scattered diaspora under Imperial occupation; secondary option as a unified power.',
    loreStatus: 'limited',
    loreNote: 'No playable faction. Mandalore is not fixed as a playable capital to avoid contradicting the campaign.',
    color: '#8a9a5b',
    emblem: null,
    image: null,
    politics: 'Autonomous clans, leadership by merit and honor.',
    military: 'Elite infantry and mercenaries; no state navy.',
    economy: 'Mercenary contracts and spoils.',
    diplomacy: 'Loyalty to the contract; neutrality between clans.',
    aiProfile: 'Mercenary: backs the highest bidder, strong garrisons.',
    territories: { planets: [], zones: [], note: 'No assigned planets; they operate as bases/garrisons.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Underworld', reason: 'No own wings; mercenary fallback, Neutral side.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'base' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Independent',
    name: 'Independent Systems',
    shortName: 'Free Worlds',
    description: 'Independent worlds and colonists surviving among giants. Playable heir of the current colonists (Settlers).',
    category: 'regional',
    continuity: 'mixed',
    eraStatus: 'regional',
    eraNote: 'Generic gameplay option: stands for any free world, not a specific canon.',
    loreStatus: 'gameplay',
    loreNote: 'Gameplay category, not a canon state. Receives the legacy Settlers alias.',
    color: '#6fdc73',
    emblem: null,
    image: null,
    politics: 'Local self-government, cooperative.',
    military: 'Militias and Rebel surplus; local defense.',
    economy: 'Subsistence, barter and minor trade.',
    diplomacy: 'Pragmatic neutrality and good neighborliness.',
    aiProfile: 'Survivor: does not expand, trades and defends itself.',
    territories: { planets: [], zones: [], note: 'No fixed territory; starts where the sim has free/neutral worlds.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Rebel', reason: 'Inherits Settlers: Rebel surplus, Neutral side.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: { SETTLERS: 25 } }
  },
  // ---- Criminal syndicates (5) ----
  {
    id: 'Hutt',
    name: 'Hutt Clans',
    shortName: 'Hutts',
    description: 'Hutt Clans of Hutt Space. Criminal power with territorial influence, without formal state sovereignty.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Criminal network with bases and routes; does not declare formal wars.',
    loreStatus: 'limited',
    loreNote: 'No playable faction. Nal Hutta is not assigned as an owned planet: the campaign rules.',
    color: '#c98a2b',
    emblem: null,
    image: null,
    politics: 'Kajidic council, criminal nepotism.',
    military: 'Thugs, bounty hunters and palace defense.',
    economy: 'Smuggling, gambling, slavery and ransoms.',
    diplomacy: 'Bribery and intimidation; no formal treaties.',
    aiProfile: 'Rentier: extracts credits from routes, bribes, avoids open war.',
    territories: { planets: [], zones: ['Hutt Space (influence, not sovereignty)'], note: 'Network mode: influence without full planetary ownership.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Criminal network; uses Underworld corruption in the engine.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Pyke',
    name: 'Pyke Syndicate',
    shortName: 'Pykes',
    description: 'Pyke Syndicate, spice lords of Kessel. Criminal logistics network rather than an army.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Limited presence on spice routes and mines.',
    loreStatus: 'limited',
    loreNote: 'No faction in the game. Kessel is not assigned as property.',
    color: '#7dd7ff',
    emblem: null,
    image: null,
    politics: 'Hierarchical crime family.',
    military: 'Convoy escorts and enforcers.',
    economy: 'Spice monopoly and logistics.',
    diplomacy: 'Cartel: splits territory with other syndicates.',
    aiProfile: 'Logistic: protects routes, bribes patrols.',
    territories: { planets: [], zones: ['Spice routes (trade network)'], note: 'Network over official routes, never planetary owner.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Criminal; Underworld fallback.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'BlackSun',
    name: 'Black Sun',
    shortName: 'Black Sun',
    description: 'Black Sun: vast syndicate with agents everywhere. Power in the shadows, plausible deniability.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Galaxy-wide agent network; no sovereign territory.',
    loreStatus: 'limited',
    loreNote: 'No playable faction. Operates by corruption, not conquest.',
    color: '#111111',
    emblem: null,
    image: null,
    politics: 'Hidden council (one Vigo per sector).',
    military: 'Assassins and discreet private fleets.',
    economy: 'Extortion, industrial espionage and smuggling.',
    diplomacy: 'Infiltration and blackmail.',
    aiProfile: 'Shadow: corrupts, spies, never open war.',
    territories: { planets: [], zones: [], note: 'Pure influence over foreign planets.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Underworld archetype.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'CrimsonDawn',
    name: 'Crimson Dawn',
    shortName: 'Crimson',
    description: 'Crimson Dawn: rising syndicate between Solo and the Civil War. Boundless ambition, fragile structure.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Secondary organization in the game era; limited presence.',
    loreStatus: 'limited',
    loreNote: 'No faction in the game. No fixed territories.',
    color: '#ff2b2b',
    emblem: null,
    image: null,
    politics: 'Charismatic, opaque leadership.',
    military: 'Elite guards and assassins, no regular fleets.',
    economy: 'High-level smuggling and artifacts.',
    diplomacy: 'Double game between Empire and syndicates.',
    aiProfile: 'Opportunist: high-value pinpoint strikes.',
    territories: { planets: [], zones: [], note: 'Minimal viable network.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Emerging criminal; Underworld fallback.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Crymorah',
    name: 'Crymorah',
    shortName: 'Crymorah',
    description: 'Crymorah syndicate: minor extortion and smuggling ring. Secondary option for low-profile games.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Brief canon mention; limited presence by definition.',
    loreStatus: 'limited',
    loreNote: 'Barely documented: deliberately minimal to avoid inventing lore.',
    color: '#6a7cff',
    emblem: null,
    image: null,
    politics: 'Decentralized extortion cells.',
    military: 'Local gangs, no projection.',
    economy: 'Protection and minor smuggling.',
    diplomacy: 'Survival among giants.',
    aiProfile: 'Discreet: avoids attention, small income.',
    territories: { planets: [], zones: [], note: 'Residual network.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Minor criminal; Underworld fallback.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  // ---- Insurgent organizations (2) ----
  {
    id: 'SonTuul',
    name: 'Son-tuul Pride',
    shortName: 'Son-tuul',
    description: 'Son-tuul Pride: predator group halfway between syndicate and insurgent band. Operates from hidden bases.',
    category: 'insurgent',
    continuity: 'canon',
    eraStatus: 'secondary',
    eraNote: 'Secondary option: gang with a base, no territory or regular fleets.',
    loreStatus: 'limited',
    loreNote: 'Brief canon mention (Lando). No faction in the game; no planets assigned.',
    color: '#d8b24a',
    emblem: null,
    image: null,
    politics: 'Authoritarian pack around a leader.',
    military: 'Raids from a hidden base.',
    economy: 'Looting and ransoms.',
    diplomacy: 'Force and fear on a local scale.',
    aiProfile: 'Predator: raids from base, no diplomacy.',
    territories: { planets: [], zones: [], note: 'Base mode: a single facility, never a planet.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Armed gang; Underworld/Neutral tactics.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: false, canDeclareWar: false, territoryMode: 'base' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Partisans',
    name: "Saw Gerrera's Partisans",
    shortName: 'Partisans',
    description: "Saw Gerrera's Partisans: extremist insurgency. Cells, sabotage and high civilian cost. Uneasy allies of the Rebellion.",
    category: 'insurgent',
    continuity: 'canon',
    eraStatus: 'secondary',
    eraNote: 'Active guerrilla with no territory; secondary option to the Alliance.',
    loreStatus: 'limited',
    loreNote: 'No separate faction in vanilla game. Jedha is not assigned to them as property.',
    color: '#ff7a1a',
    emblem: null,
    image: null,
    politics: 'Uncompromising ideological insurgency.',
    military: 'Cells, sabotage and bombings.',
    economy: 'Sympathizer support and captures.',
    diplomacy: 'Total confrontation with the Empire; friction with Rebels.',
    aiProfile: 'Fanatic: attacks even at a loss, spreads instability.',
    territories: { planets: [], zones: [], note: 'Influence mode: cells on foreign planets.' },
    homeHint: null,
    engineRef: { faction: 'Rebel', shipFaction: 'Rebel', reason: 'Kindred insurgency; Rebel fallback in tactics.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: false, canDeclareWar: false, territoryMode: 'influence' }),
    relations: { allies: ['Rebel'], enemies: ['Empire'], reputation: { EMPIRE: -75, REBEL: 10 } }
  }
];

// Legacy alias: old saves/URLs with `Settlers` keep working.
export const LEGACY_FACTION_ALIASES = { Settlers: 'Independent', SETTLERS: 'Independent' };

const byId = new Map(FACTIONS.map(f => [f.id.toUpperCase(), f]));

export const factionIds = () => FACTIONS.map(f => f.id);

export function resolveFactionId(id) {
  if (!id) return null;
  const key = String(id).trim().toUpperCase();
  if (byId.has(key)) return byId.get(key).id;
  const alias = LEGACY_FACTION_ALIASES[String(id).trim()] || LEGACY_FACTION_ALIASES[key];
  return alias || null;
}

export function getFaction(id) {
  const rid = resolveFactionId(id);
  return rid ? byId.get(rid.toUpperCase()) : null;
}

export const listFactions = () => FACTIONS.slice();
export const factionsByCategory = cat => FACTIONS.filter(f => f.category === cat);
export const playableFactions = () => FACTIONS.filter(f => f.capabilities.canBePlayable);

// Tactical sim bridge (Phase 4/6): global faction -> allowed engine faction.
// Never invents sides: only Empire/Rebel/Underworld/Neutral.
export function engineFactionOf(id) {
  return getFaction(id)?.engineRef?.faction || 'Neutral';
}

export function engineShipFactionOf(id) {
  return getFaction(id)?.engineRef?.shipFaction || 'Rebel';
}

/** Validates the catalog: unique IDs, enums, engineRefs and cross references. */
export function validateFactions(list = FACTIONS) {
  if (!Array.isArray(list)) return { ok: false, reason: 'not an array' };
  if (list.length !== 15) return { ok: false, reason: `want 15 factions, got ${list.length}` };
  const seen = new Set();
  const ENGINE_OK = new Set(['EMPIRE', 'REBEL', 'UNDERWORLD', 'NEUTRAL']);
  for (const f of list) {
    if (!f || typeof f !== 'object') return { ok: false, reason: 'bad entry' };
    for (const k of ['id', 'name', 'shortName', 'description', 'category', 'continuity', 'eraStatus', 'loreStatus', 'color', 'politics', 'military', 'economy', 'diplomacy', 'aiProfile', 'territories', 'engineRef', 'capabilities', 'relations'])
      if (!(k in f)) return { ok: false, reason: `${f.id || '?'} missing ${k}` };
    const up = String(f.id).toUpperCase();
    if (seen.has(up)) return { ok: false, reason: `duplicate id ${f.id}` };
    seen.add(up);
    if (!CATEGORIES[f.category]) return { ok: false, reason: `${f.id} bad category` };
    if (!CONTINUITIES.includes(f.continuity)) return { ok: false, reason: `${f.id} bad continuity` };
    if (!ERA_STATUSES.includes(f.eraStatus)) return { ok: false, reason: `${f.id} bad eraStatus` };
    if (!LORE_STATUSES.includes(f.loreStatus)) return { ok: false, reason: `${f.id} bad loreStatus` };
    if (!/^#[0-9a-f]{6}$/i.test(f.color)) return { ok: false, reason: `${f.id} bad color` };
    if (f.emblem !== null && typeof f.emblem !== 'string') return { ok: false, reason: `${f.id} bad emblem` };
    if (f.image !== null && typeof f.image !== 'string') return { ok: false, reason: `${f.id} bad image` };
    if (!TERRITORY_MODES.includes(f.capabilities.territoryMode)) return { ok: false, reason: `${f.id} bad territoryMode` };
    for (const k of ['canOwnPlanets', 'canOwnBases', 'canHaveFleets', 'canTrade', 'canDeclareWar', 'canBePlayable'])
      if (typeof f.capabilities[k] !== 'boolean') return { ok: false, reason: `${f.id} bad capability ${k}` };
    if (!ENGINE_OK.has(String(f.engineRef.faction || '').toUpperCase())) return { ok: false, reason: `${f.id} bad engineRef.faction` };
    if (!['EMPIRE', 'REBEL', 'UNDERWORLD'].includes(String(f.engineRef.shipFaction || '').toUpperCase()))
      return { ok: false, reason: `${f.id} bad engineRef.shipFaction` };
    if (!Array.isArray(f.territories.planets) || !Array.isArray(f.territories.zones)) return { ok: false, reason: `${f.id} bad territories` };
    for (const r of [...(f.relations.allies || []), ...(f.relations.enemies || [])]) {
      if (!String(r)) return { ok: false, reason: `${f.id} bad relation` };
      const target = String(r).toUpperCase();
      if (!seen.has(target) && !list.some(x => String(x.id).toUpperCase() === target))
        return { ok: false, reason: `${f.id} unknown relation ${r}` };
    }
  }
  const count = cat => list.filter(f => f.category === cat).length;
  if (count('great') !== 3 || count('regional') !== 5 || count('syndicate') !== 5 || count('insurgent') !== 2)
    return { ok: false, reason: `bad category split ${count('great')}/${count('regional')}/${count('syndicate')}/${count('insurgent')}` };
  return { ok: true, version: FACTION_CATALOG_VERSION, count: list.length };
}
