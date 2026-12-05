# DECISIONES TÉCNICAS (ADR ligeros)

> Registrar aquí cada decisión arquitectónica importante (regla §15).
> Formato: contexto → decisión → consecuencias → alternativas descartadas.

## ADR-001 — Fork evolutivo, no rewrite ni port

- **Fecha**: 2026-12-05 (HITO 0).
- **Contexto**: motor maduro (93%+ cobertura, 315 ficheros game, lockstep, WASM).
- **Decisión**: conservar núcleo (`ted.js`, `terrain.js`, `sim.js`, `land.js`, `galactic.js`, `shooter.js`, formatos) y añadir `public/js/rpg/` desacoplado.
- **Consecuencias**: migraciones upstream posibles; prohibido modificar firmas del núcleo sin ADR.
- **Descartado**: rewrite Unity/Godot, port a motor nuevo.

## ADR-002 — WebGL base, WebGPU opcional

- **Contexto**: `gpu/renderer.js` ya abstrae WebGL/WebGPU; perf con instancing/batching.
- **Decisión**: compatibilidad = WebGL; WebGPU solo mejora. Sin dependencia nueva de render.
- **Consecuencias**: shaders nuevos deben compilar en WebGL1/2.

## ADR-003 — Terreno procedural compatible, no esférico

- **Contexto**: auditoría terreno: malla única + apron, `CELL=20`, sin chunks/LOD/streaming.
- **Decisión**: planeta = plano local + skydome por bioma; generador devuelve estructura `t` idéntica a `parseTerrain`. Esferas/voxel/transición orbital continua quedan fuera.
- **Consecuencias**: HITO 2 sin cambios de motor; HITO 3 añade chunking nuevo sin tocar `buildTerrain` original.
- **Descartado**: planetas esféricos, voxel global.

## ADR-004 — Economía por capas sobre fiscal existente

- **Contexto**: `galacticeconomy.js` es fiscal (`planetIncome/stepIncome`), sin mercancías.
- **Decisión**: no reescribirla; capa `rpg/economy/` observa `stepIncome/onProductionEvent` y añade goods/producción/precios/rutas. Tick lento, no por frame.
- **Consecuencias**: dos contabilidades reconciliadas en `save-adapter` (fiscal + mercado).

## ADR-005 — Reutilizar Shooter / SpaceShooter como avatar

- **Contexto**: `shooter.js:Shooter` (a pie, 1ª/3ª) y `spaceshooter.js` (pilotaje, asientos) ya resuelven cámara, input, colisión, red.
- **Decisión**: RPG a pie y pilotaje envuelven estas clases, no nuevas desde cero.
- **Consecuencias**: controles y netcode heredados; quirks heredados se documentan, no se forklean.

## ADR-006 — Guardado extendido compatible

- **Contexto**: `.swrsave` v2 propio (`snapshot/restore`, `snapshotGalaxy/applyGalaxy`), no lee `.sav`.
- **Decisión**: formato RPG = v3 que incluye v2 + bloques `rpg/economy/missions`; lector mantiene compat v2.
- **Consecuencias**: saves viejos cargan (sin RPG); saves RPG no abren en upstream (aceptado).

## ADR-007 — Workers/WASM para pesado, nunca hilo principal

- **Contexto**: `pathsearch/landpose.wasm`, `pathworker/collectworker/renderworker` ya descargan IA/path/render.
- **Decisión**: generación planetaria, LOD y economía pesada van a Worker dedicado nuevo; WASM solo si perf lo exige y con `npm run wasm` reproducible.
- **Consecuencias**: `heightAt` debe ser callable desde Worker (portar lógica pura, no DOM/THREE).

## ADR-008 — MCP solo dev, API semántica

- **Contexto**: sin MCP hoy; `server.mjs` ya restringe a localhost + COOP/COEP.
- **Decisión**: `rpg/mcp/` solo bajo `--dev`, WS localhost, funciones `inspect_*/spawn_*/teleport_*/advance_*` sobre adaptadores, nunca DOM scraping.
- **Consecuencias**: cero superficie en prod; tests pueden usar MCP.

---
### Plantilla para nuevas ADR

```md
## ADR-XXX — Título
- Fecha / Hito:
- Contexto:
- Decisión:
- Consecuencias:
- Descartado:
```
