# ARQUITECTURA — Estado real auditado + propuesta de extensión

> Auditoría a 05/12/2026, rama `main` (`b3283bb`). Todo lo descrito existe en el repo.
> Lo marcado **[PROPUESTO]** no existe aún.

## 1. Mapa del repo

```
server.mjs                  # dev server http://localhost:8377, sirve public/ + /asset/ desde MEG/carpeta
public/                     # todo el juego (sin build step)
  index.html / play.html / land.html / viewer.html / planet-audit.html
  js/
    vfs.js / megfs (tools/) # VFS: MEG + loose + mods apilados, findFiles/fetchBinary/fetchText
    gamedata.js             # DB XML (tipos, variantes, constantes, textos), lenguajes
    ted.js                  # mapas TED: parseTED/parseTerrain/parseZones/loadMap/startEnvironment
    alo.js / ala.js         # modelos y animaciones
    dds.js / model.js       # texturas y construcción Three.js
    gfx.js / gpu/*.js       # render WebGL/WebGPU, instancing/batching
    audio.js / lua*.js      # audio + Lua (Fengari, scripts objeto/IA/scoring)
    game/  (~315 ficheros)  # simulación + HUD + modos
  vendor/three, fengari, ffmpeg
tools/  (~200 test-*.mjs + run-tests.mjs + megfs.mjs + build.mjs ...)
wasm/   pathsearch.ts, landpose.ts  → public/js/game/*.wasm
lobby/  multijugador (wrangler/Cloudflare)
src-tauri/ app desktop + android
```

`public/js/main.js` (~importa >100 módulos game/) es el bootstrap táctico/galáctico.
`public/js/game/sim.js` = `World/Player/Team` + `LOGIC_FPS`.
`public/js/game/netgame.js` + `net.js` = lockstep (`Lockstep, TURN`), tests `test-lockstep*.mjs`.

## 2. Ciclo de actualización (real)

- **Simulación determinista por turnos** (lockstep) para multi/replay. Semilla vía `simrandom.js` (`seedSim/simSeed`).
- **Workers**: `pathworker.js`, `collectworker.js`/`collectjobs.js`, `jobworker.js`, `renderworker.js`, `particleworker.js`, `fetchworker.js`, `spacebattleworker.js` / `spacecampaignworker.js`. IA pesada y pathfinding fuera del hilo principal cuando es posible.
- **WASM**: `pathsearch.wasm` (rutas) + `landpose.wasm` (poses soldados). Recompilar con `npm run wasm` (assemblyscript).
- **Render separado de sim**: `game/render.js`, `gpu/renderer.js`, `programs*.js`. F2 = perf overlay (`benchoverlay.js`, `perfsampler.js`).
- **Velocidad/pausa**: `galacticspeed.js`, `galacticpause.js`, `tacticalrules.js`.

## 3. Datos originales (no tocar)

- Formatos en `progression.md`: MEG, XML con herencia, MasterTextFile, ALO/ALA, TED, DDS, MTD/TGA, SFX, CommandBar, fuentes, Lua 5.0, FXO reescritos a mano, Bink parcial, guardado propio `.swrsave` (`SAVE_VERSION=2`, NO lee `.sav` originales — acción pendiente documentada).
- Carga: `tools/megfs.mjs` (node) + `public/js/vfs.js` (browser). Mods apilados por orden (`mods.js`, `localfolder.js`, `pack.js`/OPFS).
- Texto/localización: `language.js`, `fonts.js`, `dialogtext.js`.

## 4. Modos existentes

| Modo | Entrada | Sim |
|---|---|---|
| Space skirmish | `play.html?autostart...&map=KUAT` | `sim.js`, `space*.js`, `fighter*.js`, `shots.js`, `hangar.js` |
| Land skirmish | `play.html?mode=land` | `land.js` (9681 lín.), `landgame.js`, `landbrain.js` (IA), `landai.js`, `landcollide.js`, `landpath.js`+WASM |
| Galactic Conquest | frontend → `galactic.js` (4914 lín.) + `galaxy.js` + 50× `galactic*.js` | `galacticai.js`, `galacticproduction.js`, `galacticeconomy.js`, `galacticroutes.js`, `galacticdiplomacy→galacticpolitics/relation` |
| Battlefront (a pie / pilotaje) | `shooter.js` (10569 lín., clase `Shooter`), `spaceshooter.js` (clase pilotable + `SeatBoard`, `spacegunner.js`) | Reutiliza `LandWorld` y `World`; no es modo aislado |
| Multi | `lobby.js`, `multiplayer.js`, `netgame.js`, `galacticnet/network`, `hotjoin.js`, `replay.js` | Lockstep + `mirror.js` (`spacemirror.js`) |
| Benchmarks | `?benchmark=100` | `benchfleet.js`, `galacticbenchmark.js` |

## 5. Sistemas clave para reutilizar (puertos de integración)

- **Terreno**: `ted.js:parseTED/parseTerrain` → `game/terrain.js:heightAt/CELL=20/buildTerrain/apronGrid` → `landsurface.js:surfaceAt/surfaceEffect`. Ver `PLANET_TERRAIN_AUDIT.md`.
- **Colisión/altura**: `heightAt()`, `landcollide.js:collides/terrainRound/tickCollisions`, `collmesh.js`, `hitgrid.js`.
- **Pathfinding**: `landpath.js:LandPaths` + `pathsearch.wasm` + `pathcore.js/pathfind.js/routebatch.js/airoute.js`.
- **Economía GC actual**: `galacticeconomy.js:planetIncome/netIncome/playerIncome/stepIncome/fiscalCycleSeconds/creditCap` + `planetstats.js:planetCreditValue` + `galacticproduction.js:queueUnit/productionCost/productionTime` + `galacticbudget.js`. **Es fiscal/estratégica, no mercado de mercancías** (ver §6).
- **Diplomacia/política**: `galacticpolitics.js`, `galacticrelation.js`, `galacticspy/sabotage/bribe/slicer`, `galacticvictory.js`.
- **Guardado**: `savegame.js:snapshot/snapshotNow/restore/saveRefs`, `galaxy.js:snapshotGalaxy/applyGalaxy`, `tacticalsave.js`, `galacticplansave/storysave`, `resume.js`.
- **HUD/UI**: `hud.js`, `landhud.js`, `galactichud.js`, `dialogs.js`, `menus.js`, `scriptui.js` (Lua UI).
- **Personaje/tercera persona**: `shooter.js:Shooter` (infantería, vehículos, `SoldierRig`, `Ragdolls`, `SkyWar`), `spaceshooter.js` (vuelo directo, cabina, asientos), `chaseview.js/directview.js/trackcam.js`.

## 6. Lo que NO existe (gaps verificados)

- Sin planetas esféricos ni transición continua espacio→superficie.
- Sin chunks/streaming/LOD de terreno (malla completa + anillo `apronGrid`). Sin generación procedural con semilla.
- Sin economía de mercancías (solo `planetIncome` fiscal + `blackmarket*.js` táctico + `tradeRouteFiles` leídos pero sin simulación de oferta/demanda/precios).
- Sin RPG (stats, inventario, reputación, misiones). Solo `bounty.js`, `creditsroll.js`, `objectives.js`, `randomstory.js` tácticos.
- Sin MCP (`inspect_*`, `spawn_*`, etc. no existen).
- Guardado propio no lee `.sav` originales.

## 7. Arquitectura objetivo [PROPUESTO] — capas nuevas sin romper núcleo

```
public/js/rpg/               # [NUEVO] desacoplado, feature-flagged
  galaxy-sim/   # envoltorio sobre galaxy.js + economy extendida (tick LOD por distancia)
  rpg-core/     # player, stats, inventory, reputation, properties
  space-sim/    # pilotaje (envuelve spaceshooter), navegación, minería, contrabando
  planet-explore/ # terreno procedural por semilla + streaming chunks (reusa heightAt/material)
  economy/      # mercancías, producción/consumo, mercado, rutas autónomas
  missions/     # generador procedural desde estado galáctico
  persistence/  # snapshot unificado (galaxia+jugador+mundo) sobre savegame.js
  mcp/          # solo dev: WebSocket local, desactivado en prod
```

Reglas:

- Nuevos módulos **importan** del núcleo (`terrain.js`, `galaxy.js`, `savegame.js`, `sim.js`), nunca al revés.
- Event bus propio `rpg/events.js` que observa `enteredOrbit`, `onProductionEvent`, `storyCreditChange`, etc., sin modificar firmas.
- Cada capa con flag `?rpg=1` / setting, y tests `tools/test-rpg-*.mjs`.
- Simulación en 3 niveles: estratégica (tick lento, ej. `stepIncome`), local (tiempo real), render (solo visible). Priorizar lo próximo al jugador.

Diagrama:

```
[Datos originales] → [VFS/gamedata/ted] → [Núcleo: space|land|galactic|shooter]
        ↑                                              ↓ eventos
[RPG persistence] ← [missions] ← [galaxy-sim + economy] ←┘
        ↓
[planet-explore stream] + [space-sim pilot] → [render/gpu]
        ↓ (solo dev)
      [mcp server]
```
