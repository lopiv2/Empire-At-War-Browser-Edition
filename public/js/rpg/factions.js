// FASE 2 — Catálogo centralizado de facciones RPG (15 opciones).
//
// Fuente única para la selección de facción en la creación del personaje.
// No importa el motor (sin `game/*`, sin DOM): puro y testeable en Node.
// La simulación, la UI y el guardado importan desde aquí; nunca al revés.
//
// Reglas de honestidad (auditoría Fase 1):
// - Solo Empire/Rebel/Underworld existen como facciones jugables en
//   Data/XML/Factions.xml. El resto NO tiene Starting_Forces ni naves propias.
// - Por eso cada entrada trae `engineRef` (puente táctico) y `territories`
//   vacío salvo nota documentada: no se inventan capitales ni planetas.
// - `Settlers` (creación actual) no es una de las 15: se conserva como alias
//   legacy hacia `Independent` para no romper saves antiguos (Fase 5).

export const FACTION_CATALOG_VERSION = 1;

export const CATEGORIES = {
  great: { id: 'great', label: 'Gran potencia', desc: 'Estado galáctico con flotas, planetas y guerra formal.' },
  regional: { id: 'regional', label: 'Potencia regional / independiente', desc: 'Control territorial limitado, sin alcance galáctico.' },
  syndicate: { id: 'syndicate', label: 'Sindicato criminal', desc: 'Redes, bases y rutas. No es un estado soberano.' },
  insurgent: { id: 'insurgent', label: 'Organización insurgente', desc: 'Células, bases e influencia. No posee planetas completos.' }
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

// engineRef.faction/shipFaction solo admite facciones reales del juego.
// shipFaction se usa como fallback en listStarterWings() cuando la facción
// no tiene alas propias en los datos (las 12 nuevas devuelven []).
// faction se usará en Fase 4/6 como bando táctico (Team 0/1/wild), nunca como
// sustituto político en la sim.
export const FACTIONS = [
  // ---- Grandes potencias (3) ----
  {
    id: 'Empire',
    name: 'Galactic Empire',
    shortName: 'Empire',
    description: 'Régimen autoritario que controla la mayor parte de la galaxia conocida. Doctrina Tarkin: orden mediante superioridad militar y miedo.',
    category: 'great',
    continuity: 'canon',
    eraStatus: 'active',
    eraNote: 'Potencia dominante durante la época de Empire at War.',
    loreStatus: 'documented',
    loreNote: 'Facción jugable original (Factions.xml:Empire). Territorios desde Starting_Forces de campaña, no hardcodeados aquí.',
    color: '#4f8fd0',
    emblem: null,
    image: null,
    politics: 'Centralizado, jerárquico, militarista.',
    military: 'Flotas pesadas, superioridad numérica y estaciones de batalla.',
    economy: 'Fiscal e industrial a escala galáctica.',
    diplomacy: 'Coerción y ultimátums; no negocia entre iguales.',
    aiProfile: 'Expansionista: concentra flotas en frontera y declara guerras formales.',
    territories: { planets: [], zones: [], note: 'Dinámico: planetas con owner Empire en la sim. Sin lista fija para no inventar canon.' },
    homeHint: null,
    engineRef: { faction: 'Empire', shipFaction: 'Empire', reason: 'Facción original del juego.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: ['Rebel', 'Partisans'], reputation: { REBEL: -50, UNDERWORLD: -25 } }
  },
  {
    id: 'Rebel',
    name: 'Rebel Alliance',
    shortName: 'Rebels',
    description: 'Alianza descentralizada de células que lucha por restaurar la República. Guerra asimétrica y apoyo popular.',
    category: 'great',
    continuity: 'canon',
    eraStatus: 'active',
    eraNote: 'En guerra abierta contra el Imperio durante la época del juego.',
    loreStatus: 'documented',
    loreNote: 'Facción jugable original (Factions.xml:Rebel).',
    color: '#e0352b',
    emblem: null,
    image: null,
    politics: 'Coalición democrática y descentralizada.',
    military: 'Cazas polivalentes, incursiones y movilidad.',
    economy: 'Apoyo clandestino y ayuda externa; base fiscal débil.',
    diplomacy: 'Alianzas con independientes e insurgentes afines.',
    aiProfile: 'Guerrilla: incursiones contra objetivos débiles, evita fortalezas.',
    territories: { planets: [], zones: [], note: 'Dinámico desde la sim. Sin capitales fijadas aquí.' },
    homeHint: null,
    engineRef: { faction: 'Rebel', shipFaction: 'Rebel', reason: 'Facción original del juego.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: ['Partisans'], enemies: ['Empire'], reputation: { EMPIRE: -50 } }
  },
  {
    id: 'Underworld',
    name: 'Zann Consortium',
    shortName: 'Zann',
    description: 'Consorcio criminal de Tyber Zann. Corrupción, mercado negro y flotas piratas. Actúa entre Imperio y Rebelión.',
    category: 'great',
    continuity: 'legends',
    eraStatus: 'active',
    eraNote: 'Tercera campaña jugable de Forces of Corruption; activo en esta época.',
    loreStatus: 'documented',
    loreNote: 'Facción jugable original como Underworld (Factions.xml:Underworld). Benefits_From_Corruption.',
    color: '#ffb13d',
    emblem: null,
    image: null,
    politics: 'Caudillaje criminal con estructura paramilitar.',
    military: 'Flotas ágiles, corrupción planetaria antes que invasión.',
    economy: 'Corrupción, siphon de créditos, mercado negro y piratería.',
    diplomacy: 'Oportunista: soborna y traiciona según beneficio.',
    aiProfile: 'Parásito: corrompe planetas ricos, evita guerra frontal prolongada.',
    territories: { planets: [], zones: [], note: 'Dinámico. Usa politicalOwner/corruptionOwner del motor cuando exista.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Underworld ES el Consorcio de Zann en FoC.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: { EMPIRE: -10, REBEL: -10 } }
  },
  // ---- Potencias independientes y regionales (5) ----
  {
    id: 'CorporateSector',
    name: 'Corporate Sector Authority',
    shortName: 'CSA',
    description: 'Autoridad corporativa que administra el Sector Corporativo con autonomía imperial. Seguridad privada y pragmatismo comercial.',
    category: 'regional',
    continuity: 'legends',
    eraStatus: 'regional',
    eraNote: 'Poder regional autónomo; no beligerante galáctico en esta época.',
    loreStatus: 'limited',
    loreNote: 'Sin facción jugable en Factions.xml. Sin planetas fijados: el mapa de campaña manda.',
    color: '#9db8c7',
    emblem: null,
    image: null,
    politics: 'Directorio corporativo autoritario.',
    military: 'Fuerzas de seguridad (Espos) defensivas, sin flotas de asalto galácticas.',
    economy: 'Comercio e industria pesada regional.',
    diplomacy: 'Neutralidad armada y contratos con quien pague.',
    aiProfile: 'Defensivo: conserva territorio, comercia, evita guerras.',
    territories: { planets: [], zones: ['Sector Corporativo (zona de influencia, sin planetas fijados)'], note: 'Zona nominal; los planetas concretos los decide la sim/campaña.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Underworld', reason: 'Sin datos propios; naves mercenarias como fallback, bando Neutral en táctica.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: true, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Hapes',
    name: 'Hapes Consortium',
    shortName: 'Hapes',
    description: 'Matriarcado aislacionista del Cúmulo de Hapes. Flota propia y escaso contacto exterior en esta época.',
    category: 'regional',
    continuity: 'legends',
    eraStatus: 'regional',
    eraNote: 'Aislado durante la Guerra Civil Galáctica; presencia limitada fuera del Cúmulo.',
    loreStatus: 'limited',
    loreNote: 'Sin facción en el juego. No se fijan mundos del Cúmulo para no inventar mapa.',
    color: '#b98cff',
    emblem: null,
    image: null,
    politics: 'Monarquía matriarcal cerrada.',
    military: 'Flota Hapan defensiva (limitada fuera de su espacio).',
    economy: 'Autárquica con lujo y comercio selectivo.',
    diplomacy: 'Aislacionismo; contactos puntuales.',
    aiProfile: 'Aislacionista: no expande, defiende su zona.',
    territories: { planets: [], zones: ['Cúmulo de Hapes (influencia nominal)'], note: 'Sin planetas del juego asignados.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Rebel', reason: 'Fallback Rebel por perfil defensivo/aliado potencial; bando Neutral.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Chiss',
    name: 'Chiss Ascendancy',
    shortName: 'Chiss',
    description: 'Ascendencia Chiss de las Regiones Desconocidas. Disciplina extrema y no agresión salvo amenaza directa.',
    category: 'regional',
    continuity: 'mixed',
    eraStatus: 'regional',
    eraNote: 'Poder de las Regiones Desconocidas; presencia mínima en la galaxia conocida en esta época.',
    loreStatus: 'limited',
    loreNote: 'Thrawn es canon; la Ascendencia como estado es mayormente Legends. Sin facción en el juego.',
    color: '#2bd9c7',
    emblem: null,
    image: null,
    politics: 'Oligarquía de casas, doctrina de no agresión preventiva.',
    military: 'Fuerzas pequeñas, tecnología avanzada y disciplina.',
    economy: 'Autosuficiente; comercio exterior mínimo.',
    diplomacy: 'No intervencionista; pactos defensivos puntuales.',
    aiProfile: 'Contención: solo responde a agresiones fronterizas.',
    territories: { planets: [], zones: ['Regiones Desconocidas (fuera del mapa jugable)'], note: 'Sin representación planetaria en el mapa de campaña.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Empire', reason: 'Perfil disciplinado; fallback imperial para cazas, bando Neutral.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: true, canTrade: false, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Mandalorian',
    name: 'Mandalorian Clans',
    shortName: 'Mandalore',
    description: 'Clanes mandalorianos fragmentados: cultura guerrera sin estado unificado en esta época. Mercenarios y lealtades divididas.',
    category: 'regional',
    continuity: 'canon',
    eraStatus: 'regional',
    eraNote: 'Diáspora fragmentada bajo ocupación imperial; opción secundaria como potencia unificada.',
    loreStatus: 'limited',
    loreNote: 'Sin facción jugable. No se fija Mandalore como capital jugable para no contradecir la campaña.',
    color: '#8a9a5b',
    emblem: null,
    image: null,
    politics: 'Clanes autónomos, liderazgo por mérito y honor.',
    military: 'Infantería y mercenarios de élite; sin armada estatal.',
    economy: 'Contratos mercenarios y botín.',
    diplomacy: 'Lealtad al contrato; neutralidad entre clanes.',
    aiProfile: 'Mercenario: apoya al mejor postor, guarniciones fuertes.',
    territories: { planets: [], zones: [], note: 'Sin planetas asignados; operan como bases/guarniciones.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Underworld', reason: 'Sin alas propias; fallback mercenario, bando Neutral.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'base' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Independent',
    name: 'Independent Systems',
    shortName: 'Free Worlds',
    description: 'Mundos y colonos independientes que sobreviven entre gigantes. Heredero jugable de los colonos (Settlers) actuales.',
    category: 'regional',
    continuity: 'mixed',
    eraStatus: 'regional',
    eraNote: 'Opción genérica de juego: representa cualquier mundo libre, no un canon concreto.',
    loreStatus: 'gameplay',
    loreNote: 'Categoría de juego, no estado canon. Recibe el alias legacy Settlers.',
    color: '#6fdc73',
    emblem: null,
    image: null,
    politics: 'Autogobierno local y cooperativo.',
    military: 'Milicias y excedente rebelde; defensa local.',
    economy: 'Subsistencia, trueque y comercio menor.',
    diplomacy: 'Neutralidad pragmática y buena vecindad.',
    aiProfile: 'Superviviente: no expande, comercia y se defiende.',
    territories: { planets: [], zones: [], note: 'Sin territorio fijo; empieza donde la sim tenga mundos libres/neutrales.' },
    homeHint: null,
    engineRef: { faction: 'Neutral', shipFaction: 'Rebel', reason: 'Hereda Settlers: excedente Rebel, bando Neutral.' },
    capabilities: cap({ canOwnPlanets: true, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'planet' }),
    relations: { allies: [], enemies: [], reputation: { SETTLERS: 25 } }
  },
  // ---- Sindicatos criminales (5) ----
  {
    id: 'Hutt',
    name: 'Hutt Clans',
    shortName: 'Hutts',
    description: 'Clanes Hutt del Espacio Hutt. Poder criminal con influencia territorial, sin soberanía estatal formal.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Red criminal con bases y rutas; no declara guerras formales.',
    loreStatus: 'limited',
    loreNote: 'Sin facción jugable. No se asigna Nal Hutta como planeta poseído: la campaña manda.',
    color: '#c98a2b',
    emblem: null,
    image: null,
    politics: 'Consejo de kajidics, nepotismo criminal.',
    military: 'Matones, cazarrecompensas y defensa de palacios.',
    economy: 'Contrabando, juego, esclavitud y rescates.',
    diplomacy: 'Soborno e intimidación; sin tratados formales.',
    aiProfile: 'Rentista: extrae créditos de rutas, soborna, evita guerra abierta.',
    territories: { planets: [], zones: ['Espacio Hutt (influencia, no soberanía)'], note: 'Modo network: influencia sin owner planetario completo.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Red criminal; usa corrupción Underworld en el motor.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Pyke',
    name: 'Pyke Syndicate',
    shortName: 'Pykes',
    description: 'Sindicato Pyke, señores de la especia de Kessel. Red logística criminal más que ejército.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Presencia limitada a rutas de especia y minas.',
    loreStatus: 'limited',
    loreNote: 'Sin facción en el juego. Sin Kessel asignado como propiedad.',
    color: '#7dd7ff',
    emblem: null,
    image: null,
    politics: 'Familia criminal jerárquica.',
    military: 'Escoltas y sicarios de convoyes.',
    economy: 'Monopolio de especia y logística.',
    diplomacy: 'Cartel: reparte territorios con otros sindicatos.',
    aiProfile: 'Logístico: protege rutas, soborna patrullas.',
    territories: { planets: [], zones: ['Rutas de especia (red comercial)'], note: 'Network sobre rutas oficiales, nunca owner planetario.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Criminal; fallback Underworld.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'BlackSun',
    name: 'Black Sun',
    shortName: 'Black Sun',
    description: 'Sol Negro: vasto sindicato con agentes en todas partes. Poder en la sombra, plausible deniability.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Red galáctica de agentes; sin territorio soberano.',
    loreStatus: 'limited',
    loreNote: 'Sin facción jugable. Opera por corrupción, no por conquista.',
    color: '#111111',
    emblem: null,
    image: null,
    politics: 'Cúpula oculta (un Vigo por sector).',
    military: 'Asesinos y flotas privadas discretas.',
    economy: 'Extorsión, espionaje industrial y contrabando.',
    diplomacy: 'Infiltración y chantaje.',
    aiProfile: 'Sombra: corrompe, espía, nunca guerra abierta.',
    territories: { planets: [], zones: [], note: 'Influence puro sobre planetas ajenos.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Arquetipo Underworld.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: true, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'CrimsonDawn',
    name: 'Crimson Dawn',
    shortName: 'Crimson',
    description: 'Amanecer Carmesí: sindicato emergente entre Solo y la Guerra Civil. Ambición desmedida, estructura frágil.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Organización secundaria en la época del juego; presencia limitada.',
    loreStatus: 'limited',
    loreNote: 'Sin facción en el juego. Sin territorios fijados.',
    color: '#ff2b2b',
    emblem: null,
    image: null,
    politics: 'Liderazgo carismático y opaco.',
    military: 'Guardias y asesinos de élite, sin flotas regulares.',
    economy: 'Contrabando de alto nivel y artefactos.',
    diplomacy: 'Doble juego entre Imperio y sindicatos.',
    aiProfile: 'Oportunista: golpes puntuales de alto valor.',
    territories: { planets: [], zones: [], note: 'Network mínimo viable.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Criminal emergente; fallback Underworld.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Crymorah',
    name: 'Crymorah',
    shortName: 'Crymorah',
    description: 'Sindicato Crymorah: red menor de extorsión y contrabando. Opción secundaria para partidas de bajo perfil.',
    category: 'syndicate',
    continuity: 'canon',
    eraStatus: 'limited',
    eraNote: 'Mención breve en canon; presencia limitada por definición.',
    loreStatus: 'limited',
    loreNote: 'Apenas documentado: deliberadamente mínimo para no inventar lore.',
    color: '#6a7cff',
    emblem: null,
    image: null,
    politics: 'Células extorsionadoras descentralizadas.',
    military: 'Bandas locales, sin proyección.',
    economy: 'Protección y contrabando menor.',
    diplomacy: 'Supervivencia entre gigantes.',
    aiProfile: 'Discreto: evita atención, pequeños ingresos.',
    territories: { planets: [], zones: [], note: 'Network residual.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Menor criminal; fallback Underworld.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: true, canDeclareWar: false, territoryMode: 'network' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  // ---- Organizaciones insurgentes (2) ----
  {
    id: 'SonTuul',
    name: 'Son-tuul Pride',
    shortName: 'Son-tuul',
    description: 'Orgullo de Son-tuul: grupo depredador a medio camino entre sindicato y partida insurgente. Opera desde bases ocultas.',
    category: 'insurgent',
    continuity: 'canon',
    eraStatus: 'secondary',
    eraNote: 'Opción secundaria: banda con base, sin territorio ni flotas regulares.',
    loreStatus: 'limited',
    loreNote: 'Mención breve en canon (Lando). Sin facción en el juego; sin planetas asignados.',
    color: '#d8b24a',
    emblem: null,
    image: null,
    politics: 'Manada autoritaria en torno a un cabecilla.',
    military: 'Incursiones desde base oculta.',
    economy: 'Saqueo y rescates.',
    diplomacy: 'Fuerza y miedo a escala local.',
    aiProfile: 'Depredador: raids desde base, sin diplomacia.',
    territories: { planets: [], zones: [], note: 'Modo base: una instalación, nunca un planeta.' },
    homeHint: null,
    engineRef: { faction: 'Underworld', shipFaction: 'Underworld', reason: 'Banda armada; táctica Underworld/Neutral.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: false, canDeclareWar: false, territoryMode: 'base' }),
    relations: { allies: [], enemies: [], reputation: {} }
  },
  {
    id: 'Partisans',
    name: "Saw Gerrera's Partisans",
    shortName: 'Partisans',
    description: 'Partisanos de Saw Gerrera: insurgencia extremista. Células, sabotaje y coste civil alto. Aliados incómodos de la Rebelión.',
    category: 'insurgent',
    continuity: 'canon',
    eraStatus: 'secondary',
    eraNote: 'Guerrilla activa pero sin territorio; opción secundaria frente a la Alianza.',
    loreStatus: 'limited',
    loreNote: 'Sin facción separada en el juego vanilla. No se les asigna Jedha como propiedad.',
    color: '#ff7a1a',
    emblem: null,
    image: null,
    politics: 'Insurgencia ideológica intransigente.',
    military: 'Células, sabotaje y atentados.',
    economy: 'Apoyo simpatizante y capturas.',
    diplomacy: 'Confrontación total con el Imperio; fricción con Rebeldes.',
    aiProfile: 'Fanático: ataca aunque pierda, genera inestabilidad.',
    territories: { planets: [], zones: [], note: 'Modo influence: células sobre planetas ajenos.' },
    homeHint: null,
    engineRef: { faction: 'Rebel', shipFaction: 'Rebel', reason: 'Insurgencia afín; fallback Rebel en táctica.' },
    capabilities: cap({ canOwnPlanets: false, canOwnBases: true, canHaveFleets: false, canTrade: false, canDeclareWar: false, territoryMode: 'influence' }),
    relations: { allies: ['Rebel'], enemies: ['Empire'], reputation: { EMPIRE: -75, REBEL: 10 } }
  }
];

// Alias legacy: saves/URLs antiguas con `Settlers` siguen funcionando.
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

// Puente sim táctica (Fase 4/6): facción global -> facción motor admitida.
// Nunca inventa bandos: solo Empire/Rebel/Underworld/Neutral.
export function engineFactionOf(id) {
  return getFaction(id)?.engineRef?.faction || 'Neutral';
}

export function engineShipFactionOf(id) {
  return getFaction(id)?.engineRef?.shipFaction || 'Rebel';
}

/** Valida el catálogo: IDs únicos, enums, engineRefs y referencias cruzadas. */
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
