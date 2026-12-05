# SISTEMAS EXISTENTES — Inventario verificado en código

> Fuente: lectura directa de `public/js`, `tools/`, `wasm/`, `progression.md` (cobertura 93.6% space, 99.4% land, 100% GC según su inventario).
> "Done" = funciona jugable; "Partial" = simplificado/aproximación (ver `progression.md`).

## 1. Formatos y carga (86.8%)

| Sistema | Archivo | Estado |
|---|---|---|
| MEG + override + loose + mods apilados | `tools/megfs.mjs`, `public/js/vfs.js`, `mods.js`, `pack.js` | Done |
| XML con herencia de variantes | `gamedata.js` (`db`, `ObjType`) | Done |
| MasterTextFile | `gamedata.js`, `language.js` | Done |
| ALO (skeleton/mesh/material/proxy/partículas) | `alo.js`, `model.js` | Done |
| ALA animaciones | `ala.js` | Done |
| TED mapas | `ted.js` (`parseTED`, `loadMap`) | Done (env aleatorio, ver `pickEnvironment`) |
| DDS DXT1/3/5 + mipmaps | `dds.js`, `ddsworker.js`, `ddsmips.js` | Done |
| MTD/TGA iconos | `icons.js` | Done |
| SFX/música | `audio.js`, `speech.js` | Done |
| CommandBar | `game/componenttext.js`, `slotrows.js` | Done |
| FXO reescritos (terrain/water/planet/mesh) | `model.js`, `game/terrain.js`, `d3d9/material.js` | Partial (anotaciones FXO, reemplazos mod no ejecutados) |
| Fuentes GDI/browser | `fonts.js`, `nativefont.js`, `fontpolicy.js` | Partial (matching GDI verificado por tests) |
| Lua 5.0 (objeto, AI plans, scoring, story) | `lua.js`, `lua50.js`, `luapersist.js`, `game/scripts.js`, `game/landscripts.js`, `game/tacticalstory.js` | Done (con lista de funciones no implementadas contabilizada) |
| Bink | `bink*.js` | Partial (solo commandbar movies) |
| Guardado propio `.swrsave` v2 | `game/savegame.js` | Partial (no lee `.sav` original) |
| Campaign/TradeRoute XML | `game/galaxy.js:loadCampaignData` | Partial (catálogo completo, recompensas/serialización pendientes) |

## 2. Espacio (sim 100%)

`sim.js` (`World/Player/Team`), `spacefleet.js`, `spacebrain.js`+`spacegoals.js`+`fighter*.js` (vuelo, dogfight grid 400u, strafing, evasión), `shots.js`+`projflight.js`+`weaponswap.js` (plomo, dispersión, mods), `abilities.js` (27+1), `hangar.js` (garrison fighters), `skywar/battle` (`skybattle.js`, `skywar.js`), `tractorbeam.js`, `superweapon/superlaser*.js`, `hullbreak.js`, `spaceoverlord.js`, `benchfleet.js`. Cámara `tacticalcameradata.js`, cinemática propia (`cinematic.js`, `spacecinematic.js`), líneas de ruta (`fleetlines.js`).

## 3. Tierra / RTS (99.4%)

- Núcleo: `land.js` (9681 lín.: `LandWorld`, `LandSquad`, `buildsFor/costOf/builds`), `landgame.js`, `landtables.js` (`TERRAIN`), `landbase.js` (garrison/captura), `landzones.js`, `landgarrison.js`.
- Terreno/render: `terrain.js` (1195 lín.), `landsurface.js`, `landdecals.js`, `landwreck.js`, `terraindig.js` (cráteres `DigMesh/craterFor`), `collmesh.js`.
- Movimiento: `landcollide.js` (`collides/terrainRound/tickCollisions`, clases `UnitCollisionClass`), `landpath.js` (`LandPaths`) + `pathsearch.wasm` + `pathcore/pathfind/routebatch/airoute/humanroute`, `hitgrid.js`.
- Combate: `landshots/landbolts/laser.js`, `landclash/combatmods/diminishing`, `landlife.js`, `landbrain.js`+`landai.js`+`aiplans/airoute` (IA), `landcommands/orders.js`, `landgoals/objectives.js`.
- Animación: `soldierrig.js`, `gaitsynth.js`, `ragdoll.js`, `posecache.js` + `landpose.wasm`, `unitposes.js`, `animkinds.js`.
- Modo Battlefront a pie: `shooter.js` (10569 lín., `Shooter`, 1ª/3ª persona, vehículos, `ShuttleWaves`, `SkyWar`, tickets, respawn, radar, ADS/hip, dodge-roll) + `landcine.js`, `shuttle.js`, `troopbay.js`. **Reutilizar para exploración planetaria.**
- Pilotaje espacial directo: `spaceshooter.js` + `directview/chaseview/trackcam` + `spacegunner.js` (`SeatBoard/seatsOf`).

## 4. Galactic Conquest (100% según inventario)

`galactic.js` (4914 lín., `GalacticGame`), `galaxy.js` (`startingGalaxy/placeStartingForce/snapshotGalaxy/applyGalaxy`), + ~55 `galactic*.js`: AI (`galacticai`), producción (`galacticproduction`: `queueUnit/productionCost/Time`, tech `raiseTech/unlockBelowTech`), economía fiscal (`galacticeconomy`: `planetIncome/netIncome/playerIncome/stepIncome`), rutas (`galacticroutes`), diplomacia (`politics/relation/spy/sabotage/bribe/slicer`), corrupción (`galacticcorruption`), impuestos/piratería/sifón (`budget/bounty/blackmarket`), autoresolve (`galacticautoresolve/tacticalautoresolve`), invasiones (`invasion/campaignbattle/campaignland`), héroes (`galacticherorespawn`), niebla (`galacticfog/fog`), radar, log/historia, películas, guardado (`plansave/storysave`), victoria, multijugador (`mpbattle/mpgalaxyframe/network/netgame/linked*`), benchmark, enciclopedia.

Economía actual = **ingreso fiscal por planeta + rutas + bonus + corrupción/piratería**, ciclo `fiscalCycleSeconds()` (~45s). No hay mercancías/precios/stock.

## 5. Render / GPU / Perf

`game/render.js`, `gpu/renderer.js`+`programs*.js`+`env.js`, `model.js:lighting/gameEffectMaterial`, `planetshader/planetlighting/skyreflect.js`, niebla (`paintFog`, regrow 6s), sombras (mapa, opcional), bloom/heat/lens opcionales, `gfx.js` (`FrameGate`, pixelRatio), `procstats/benchoverlay/perfsampler/perfreport.js` (F2), `instances.js/landinstances.js` (instancing), `renderworker/collectworker/jobworker/scanjobs.js`.

## 6. Audio / UI / HUD

Audio posicional + eventos (`audio.js`), `game/hud.js`+`landhud.js`+`galactichud.js`, `dialogs.js`+`menus.js`+`frontend.js`, `scriptui.js` (Lua UI), `advisor/hints`, `subtitles/speech`, `objectivepanel`, `healthbars`, `radar/orbitpanes/pointers/beacons`, `softcursor/cursorlock/touch/keybinds`.

## 7. Online / Multi / Persistencia

`net.js`+`game/netgame.js` (Lockstep), `lobby*.js`, `multiplayer.js`, `hotjoin.js`, `linkedmission/linkednet/linktactical.js`, `mirror/spacemirror/spacenet/shooternet.js`, `replay.js`, `desyncreport/enginehash.js`, `savegame.js` + `resume.js` + `tacticalsave/galacticplansave/storysave` + `randomstory/planpersist.js`. Tests: `test-lockstep*.mjs`, `test-net-*.mjs`, `test-save-*.mjs`, `test-mp-*.mjs`.

## 8. Tests y herramientas

- `npm test` = `tools/run-tests.mjs` (200+ `test-*.mjs`). Verificado: `--without-game` 52 passed.
- `test-module-graph.mjs` (381 módulos página, 11 workers), `bench-*.mjs`, `landprobe.mjs`, `progress.mjs` (genera `progression.md/svg`).
- `wasm/pathsearch.ts`, `wasm/landpose.ts` (`npm run wasm`).

## 9. Puntos de extensión RPG (sin romper núcleo)

1. `enteredOrbit/onOrbit (galaxy.js)` → llegada a planeta (misiones/comercio).
2. `stepIncome/playerIncome/planetIncome (galacticeconomy.js)` + `onProductionEvent (galacticproduction.js)` → observar/conectar economía extendida.
3. `queueUnit/availableUnits (galacticproduction.js)` → astilleros/estaciones del jugador.
4. `snapshotGalaxy/applyGalaxy + snapshot/restore (savegame.js)` → persistencia unificada RPG.
5. `Shooter (shooter.js)` + `spaceshooter.js` → avatar a pie / nave pilotable.
6. `heightAt/surfaceAt (terrain.js/landsurface.js)` → queries para gameplay procedural.
7. `LandWorld (land.js)` → contenedor para modo exploración (mapas generados).
8. `ScriptHost/ScriptHost` + `storyflags/objectives/randomstory` → misiones procedurales como stories.
9. `db` (`gamedata.js`) + `vfs.js` → nuevos tipos/bienes sin tocar XML original (namespace propio).
