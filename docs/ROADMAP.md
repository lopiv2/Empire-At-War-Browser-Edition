# ROADMAP — Hitos verificables (ajustable según auditoría)

> Orden orientativo del prompt, validado contra el código real.
> Cada hito termina con demo jugable + tests + verificación de no-regresión.

## HITO 0 — Fork y auditoría ✅ (este documento)

- [x] Clonar (`upstream` configurado; `origin` pendiente de crear fork).
- [x] `npm install` OK; `test-module-graph` OK; `run-tests --without-game` 52/52.
- [x] Auditoría general + terreno + sistemas.
- [x] `docs/` inicial (7 ficheros).
- [ ] **Acción humana**: crear fork en GitHub, `git remote add origin <fork>`, `git push -u origin main`, pegar commit de referencia.
- [ ] **Acción humana**: colocar copia `Star Wars Empire at War - Gold Pack` en `../Star Wars Empire at War` o `SWR_GAME` y verificar `npm start` + `play.html?autostart...` + `?mode=land` + GC.

## HITO 1 — Arquitectura de integración (sin gameplay nuevo)

> Estado 2026-12-06: implementado y verificado (ver `public/js/rpg/*.js`, `public/rpg.html`, `tools/test-rpg-hito1.mjs`).
> Solo lectura + eventos; `applyGalaxy`/restore quedan para HITO 4/6.

Objetivo: enchufes RPG sin tocar núcleo.

- Crear `public/js/rpg/` + `events.js` (bus sobre `enteredOrbit`, `onProductionEvent`, `storyCreditChange`), `flags.js` (`?rpg=1`), `registry.js` (tipos propios con prefijo `RPG_` para no colisionar con `db`).
- Adaptadores solo-lectura: `galaxy-adapter.js` (envuelve `snapshotGalaxy/applyGalaxy`), `terrain-adapter.js` (envuelve `heightAt/surfaceAt`), `save-adapter.js` (envuelve `snapshot/restore`).
- Tests: `tools/test-rpg-events.mjs`, `test-rpg-flags.mjs`. Verificar `test-module-graph` sin ciclos.
- Demo: `rpg.html?probe` que lista galaxia/terreno vía adaptadores (solo lectura).
- No-regresión: `run-tests --without-game` + 1 batalla space + 1 land + 1 GC manual.

## HITO 2 — Prototipo exploración planetaria (terreno sintético pequeño)

Objetivo: caminar a pie en terreno generado por semilla.

- `rpg/planet-explore/gen.js`: `makePlanetTerrain(seed,{n≤128,bioma})` → objeto `t` compatible (ver TERRAIN_AUDIT §7). Determinista (`seededRandom`, no `Math.random`).
- `rpg/planet-explore/world.js`: instancia `LandWorld` sintético + `Shooter` (reutiliza cámara/movimiento/colisión/armas). Sin combate obligatorio.
> Status 2026-12-06: implemented as a standalone walkable prototype
> (`public/js/rpg/planet-explore/gen.js|world.js`, demo
> `rpg.html?planet=SEED&biome=arid|snow`, `tools/test-rpg-hito2.mjs`).
> User-verified in browser: terrain renders, walk/run/jump work, strafe
> matches shooter convention (fixed 1260898).
> Scope note: the prototype reuses the engine material pipeline
> (buildTerrain) plus heightAt/surfaceAt with a provisional third-person
> avatar. Full LandWorld/Shooter integration (factions, units, combat)
> moves to HITO 3, where terrain chunks need it anyway.
- 2 biomas (ej. árido/nevado) cambiando `layers` (texturas vanilla) + `water.level` + `fog/weather`.
- Controles: WASD+ratón (los de `shooter.js`), sprint, salto (`JUMP/GRAVITY`), `heightAt` para suelo.
- Tests: determinismo (misma semilla = mismos `heights`), `surfaceAt` coherente, `heightAt` sin NaN.
- Demo: `rpg.html?planet=SEED&biome=arid`.
- Riesgo: rendimiento de `buildTerrain` en `n=128` (16k vértices, OK).

## HITO 3 — Streaming planetario (chunks + LOD)

> Status 2026-12-06: implemented (`planet-explore/chunks.js|lod.js|scatter.js|
> planet-worker.js`, chunked path in `world.js`, demos `rpg.html?planet=7&
> biome=arid|snow&n=512`, `tools/test-rpg-hito3.mjs`). Awaiting in-browser
> perf pass (target: walk 2 km without hitches; HUD shows chunks/tris/fps).

Objetivo: mundos grandes sin malla gigante.

- `chunks.js`: grid de chunks (ej. 32×32 celdas), radio carga (ej. 3), LRU evicción, LOD 2 niveles por distancia.
- `lod.js`: simplificación por submuestreo de `heights` (no nuevo algoritmo).
- `scatter.js`: `InstancedMesh` sobre `instances.js` para rocas/vegetación (modelos vanilla como placeholders), densidad por `surfaceAt`/semilla.
- Generación en Worker dedicado `planet-worker.js` (nuevo; no tocar `pathworker`).
- Colisión/path por chunk activo; `heightAt` global intacto.
- Tests perf: FPS + memoria (usar `perfsampler.js`, F2), budget instancing.
- Demo: caminar 2 km sin tirones ni OOM.

## HITO 4 — RPG Core (personaje, inventario, reputación)

> Status 2026-12-06: implemented, awaiting in-browser verification
> (`public/js/rpg/rpg-core/player|inventory|reputation|properties|persist.js`,
> explore wiring in `world.js`: NPC cast, E-interact dialog, manual barter,
> pickups, localStorage saves, energy/stamina loop; `tools/test-rpg-hito4.mjs`).

Objetivo: avatar persistente que interactúa.

- `rpg-core/player.js` (stats, XP, salud/energía sobre `Shooter`), `inventory.js` (items como tipos `RPG_*`), `reputation.js` (por facción, sobre `galacticrelation.js`), `properties.js` (naves/instalaciones como refs de `db`).
- NPC: envolver `LandSquad`/IA (`landbrain.js`) en modo pasivo (comerciantes/guardias), diálogos vía `dialogs.js`.
- Interacción: `E` sobre objeto (`raycast` + `surfaceAt`), recoger recurso (añade a inventario, marca mundo).
- Persistencia RPG en `save-adapter` (jugador + mundo local).
- Demo: hablar, comerciar manual simple, guardar/cargar avatar.

## HITO 5 — Economía dinámica (mercancías, producción, mercado)

> Status 2026-12-06: implemented and user-verified in browser
> (`public/js/rpg/economy/goods|market|simulation.js`, trader wired to the
> living market in `world.js`, `tools/test-rpg-hito5.mjs`).

Objetivo: precios vivos sobre la economía fiscal existente.

- `economy/goods.js` (tabla `RPG_GOODS`: mineral, gas, componentes, alimentos, combustible, tecnología, armas...), `economy/station.js` (productores/consumidores como `groundStructures` extendidas), `economy/market.js` (`precio = f(oferta,demanda,distancia,conflicto,bloqueo)`).
- Tick lento enganchado a `stepIncome` (no cada frame). Rutas autónomas como `galacticroutes` extendidas (transportes IA visibles como flotas).
- UI mercado sobre `galactichud/dialogs` (no duplicar HUD).
- Tests: escasez → subida precio; bloqueo → ruta alternativa; producción consume/produce.
- Demo: comprar barato/vender caro entre 2 planetas; facción construye mina autónomamente.

## HITO 6 — Simulación galáctica persistente

> Status 2026-12-06: implemented and user-verified in browser
> (`public/js/rpg/galaxy-sim/data|model|sim.js`, viewer at `rpg.html?galaxy=SEED`,
> generic save slots in `persist.js`, `tools/test-rpg-hito6.mjs`).
> Scope note: autonomous sim over the real planet map with abstract fleets
> (all-AI directors); player integration lands in HITO 8. HITO 5 economy
> stays standalone for now (shared-goods coupling is HITO 8 work).

Objetivo: galaxia que vive sola.

- `galaxy-sim/director.js`: tick estratégico (minutos juego) que usa `galacticai.js` + `galacticproduction.js` + `economy` para decidir: defender/invadir/aliar/guerra/tratar/replegar ante piratería.
- Niveles LOD sim: cercano (completo), lejano (agregado). Sin render innecesario.
- `persistence/snapshot.js`: `snapshotGalaxy` + RPG + economía + misiones en un `.swrsave` extendido (v3, compatible lectura v2).
- Tests: guerra destruye ruta → precios/misiones lo reflejan; conquista cambia `owner` + estructuras.
- Demo: acelerar sim 100× y ver mapa cambiar sin jugador.

## HITO 7 — Misiones procedurales

> Status 2026-12-06: implemented and user-verified in browser
> (`public/js/rpg/missions/templates|gen|tracker.js`, board + POIs + turn-ins
> in `world.js`, `tools/test-rpg-hito7.mjs`).
> Scope note: single-objective contracts completable on foot (gather, courier,
> patrol, profit, war effort, assault) plus bounties resolved in real land
> battles, generated from live state (level, standing, wars, market deficits);
> escort is shown locked until a later HITO 8 slice brings travel.

Objetivo: contratos coherentes con el estado.

- `missions/gen.js`: plantillas (transporte, comercio, exploración, escolta, caza, eliminación, contrabando, rescate, sabotaje, reconocimiento, minería, defensa, asalto, diplomacia) con precondiciones (facciones, relaciones, localización, economía, conflictos, reputación, política).
- Recompensas/consecuencias vía `bounty.js`/`planetIncome`/`reputation.js`.
- UI tablón sobre `dialogs.js` + `objectives.js`.
- Tests: misión imposible no se genera; completar misión cambia reputación/economía.
- Demo: 10 contratos distintos generados en 3 estados galácticos.

## HITO 8 — Integración total

> Status 2026-12-06: slices 1-7 implemented and user-verified in browser
> (slice 1: ASSAULT playable on foot via `missions/templates.js` + `tracker.js`
> visit-flow, market relief via `clearRaiders` in `economy/simulation.js`;
> slice 2: BOUNTY deploys to a real `play.html` land battle via
> `missions/battle-link.js`, outcome back through localStorage, resolved on
> return in `world.js` with `main.js` gameOver hook; slice 3: Galaxy-mode
> button in single-player menu (`frontend.js` extraModes + `main.js`),
> creation overlay (`rpg/galaxy-create.js`: Empire/Rebel/Underworld from the db
> + independent Settlers on Rebel-surplus wings, `rpg-core/professions.js`:
> Scout/Mercenary/Trader + `rpg-core/creation.js`), explore honors faction
> tint/sheet;
> `tools/test-rpg-hito8.mjs`, `tools/test-rpg-hito8-battle.mjs`,
> `tools/test-rpg-hito8-galaxy.mjs`).
> Slice 4: the picked ALO fighter parked by the landing zone (`loadShipModel`
> resolves squadron → craft → `Space_Model_Name`, normalized to SHIP_SIZE),
> boardable (E) into the galaxy map (`rpg-core/travel.js` + real
> `Planets.xml` worlds with manual-coordinates fallback, pilot-preserving
> saves, contracts stay planet-bound; `tools/test-rpg-hito8-travel.mjs`).
> Slice 5 (mapa galáctico original en Galaxy Mode): `game/galaxymap.js`
> (`GalaxyMapView`: reutiliza escena/modelos/coordenadas/rutas/cámara/
> Raycaster del motor sin inicializar economía, IA ni HUD RTS),
> `rpg/galaxy-source.js` (`startingGalaxy()` como fuente canónica +
> `applySimToGalaxy` con fallbacks documentados + `findPath` solo sobre
> links oficiales), `rpg/galaxy-map.js` (`rpg.html?galaxy=3d`, launcher K en
> `index.html` apartado 05 y panel F9; seleccionar informa y fija destino,
> nunca conquista).
> Slice 6 (viaje RPG): `rpg-core/voyage.js` (combustible en inventario,
> duración por coste oficial, bloqueos de fortificados, peligro por facción;
> determinista; `tools/test-rpg-hito9-voyage.mjs`) + encuentros e
> intercepciones con resolución abstracta; recarga y reparación de pruebas.
> Slice 7 (abordaje táctico): `missions/voyage-battle.js` + rama `?duel` en
> `main.js` (instant 1v1 con las naves exactas, créditos 0, campo
> `Space_Tactical_Map` del planeta con Kuat de reserva, auto-embarque arcade
> vía `spaceShooter`, retorno automático al mapa con `leaveTo`; la IA
> estratégica no toca el duelo y el director no genera refuerzos, como en
> campaña; `tools/test-rpg-hito9-boarding.mjs`).
> Scope note: escort still needs inter-planet travel; territorial galaxy
> consequences + full battle launch options come in later slices.

Objetivo: todo conectado.

- Flujo: explorar → misión → batalla space/land/GC → consecuencia territorial/económica → persistencia.
- Batallas modifican galaxia real (ya existe `campaignbattle/invasion`; generalizar a RPG).
- Participación directa (Battlefront) opcional en asaltos (vía `Shooter`/`spaceshooter`).
- Pass completo no-regresión: suite `run-tests` + manual space/land/GC/multi.

## HITO 9 — MCP y herramientas dev

> Status 2026-12-06: implemented and user-verified in browser
> (`public/js/rpg/debug-api.js` + `public/js/rpg/debug-panel.js`, floating
> panel F9 / `?debug` / `?05` on every page, `tools/test-rpg-debug.mjs`).
> Covers the planned surface: `inspectGameState/scene/planet/terrain/ship/
> faction/economy`, `spawnShip/spawnNPC`, `teleportPlayer`, `setPlanetOwner`,
> `generateMission`, `advanceSimulation`, `inspectPerformance`,
> `captureScreenshot` (all pure over live state, honest failures, zero impact
> when disabled; `debug-api` never statically imports `game/`).
> Scope note: delivered as in-page debug API + floating panel instead of the
> planned `rpg/mcp/server.js` WS server — same semantic APIs, no extra
> port/process in prod, localhost-only by construction. A literal MCP WS
> server was not built; if needed, it would wrap `debug-api.js` as-is.
> (Nota: el trabajo de viaje/duelos de este ciclo pertenece al HITO 8,
> slices 6-7, no al HITO 9.)

Objetivo: IA y QA pueden inspeccionar/manipular.

- `rpg/debug-api.js` + panel flotante (en todas las páginas): `inspect_game_state/scene/planet/terrain/ship/faction/economy`, `spawn_ship/npc`, `teleport_player`, `set_planet_owner`, `generate_mission`, `advance_simulation`, `inspect_performance`, `capture_screenshot` (vía `perfsampler` + canvas).
- APIs semánticas (no DOM scraping). Sin servidor extra: corre en la propia página, solo en localhost/dev.
- Tests automatizados + sim acelerada (`galacticbenchmark.js` como base).

## HITO 10 — Entrada a Galaxy Mode

> Status 2026-12-06: implemented and user-verified in browser
> (`public/js/rpg/galaxy-create.js`, `public/js/rpg/galaxy-map.js`,
> `public/js/game/galaxymap.js`, `public/rpg.css`, `tools/test-rpg-hito8-galaxy.mjs`).

Objetivo: del menú principal al RPG con lógica coherente.

- Crear piloto (facción/profesión/caza/nombre) → save `explore` → el RPG
- empieza en el mapa galáctico (`rpg.html?galaxy=3d&faction=X`, sin `?resume`:
- ese parámetro es solo retorno de batalla). La facción/profesión/nave del
- piloto fluyen al mapa (dueños, peligro, duelos, combustible inicial).
- Menú ingame con cromo nativo en mapa y tierra (Esc en cascada):
- Resume / Save game / Quit to main menu (`play.html`), con guardado
- explícito de piloto + sim.

## Dependencias críticas (si cambian, reordenar y documentar)

- HITO 3 depende de HITO 2 (chunks sobre generador compatible).
- HITO 5 depende de HITO 1 (adaptadores) + HITO 6 parcial (puede ir en paralelo con mocks de `planetIncome`).
- HITO 7 depende de HITO 5+6 (sin economía/sim no hay coherencia).
- HITO 9 puede adelantarse parcialmente (solo lectura `inspect_*` sobre adaptadores HITO 1).
