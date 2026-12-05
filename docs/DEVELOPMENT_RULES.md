# REGLAS DE DESARROLLO (obligatorias para OpenCode y humanos)

1. **Comprender antes de tocar**: leer función + dependencias + tests antes de editar. Referenciar archivo:línea en el commit.
2. **No refactors masivos**: cambios mínimos, un sistema por commit.
3. **No reemplazar por comodidad**: si existe (`terrain.js`, `land.js`, `galactic.js`, `shooter.js`...), envolver/extender. Reescribir requiere ADR.
4. **No eliminar features originales** ni romper `play.html` / `land.html` / GC / multi.
5. **Sin dependencias innecesarias**: justificar cada `npm i` (tamaño, licencia, WebGL-compat).
6. **Modular**: un fichero = una responsabilidad; evitar gigantes (>500 lín. nuevos requieren justificación; el núcleo ya los tiene por historia, no replicar).
7. **APIs internas documentadas**: cada `rpg/*` exporta JSDoc + ejemplo + test.
8. **Tests**: todo sistema nuevo trae `tools/test-rpg-*.mjs` y corre en `run-tests.mjs`. No dar por hecho sin `node tools/run-tests.mjs --without-game` (+ con juego cuando haya `SWR_GAME`).
9. **Verificar modos originales** tras cada cambio de núcleo (space + land + GC smoke).
10. **Sin datos falsos**: prohibido hardcodear/mokear como implementación final. Marcar `TODO(HITO-X)` explícito si es stub.
11. **Sin placeholders**: nada de funciones vacías presentadas como hechas.
12. **Commits pequeños**: `<área>: <qué> (<por qué>)`, ej. `rpg-events: observa enteredOrbit sin cambiar galaxy.js`.
13. **Recursos originales intactos**: no modificar `Data/*` ni assets del juego; override solo en capas propias.
14. **Licencias**: núcleo GPL-3.0-or-later; Star Wars data © Lucasfilm (no redistribuir). Vendored (three/fengari/ffmpeg) conservan su LICENSE. Nuevas altas deben ser GPL-compatibles.
15. **Registrar decisiones** en `TECHNICAL_DECISIONS.md` (ADR).
16. **Documentar puntos de extensión** tocados en `ARCHITECTURE.md` §5.
17. **Perf**: medir con F2/`perfsampler.js`; sin regresión >10% FPS en benchmark 100v100.
18. **Determinismo**: sim usa `simRandom/seedSim`, nunca `Math.random` en lógica (solo en `startEnvironment` cosmético y gen procedural con semilla explícita).
19. **Feature flags**: todo RPG tras `?rpg=1` o setting hasta HITO 8.
20. **Revisión**: al final de cada hito, actualizar `docs/*` + `progression.md` si aplica + informe de riesgos.

## Comandos de verificación

```bash
npm install
node tools/test-module-graph.mjs
node tools/run-tests.mjs --without-game
# con juego:
# SWR_GAME="G:/Juegos/Star Wars Empire at War" npm start
# http://localhost:8377/play.html?autostart&faction=Empire&enemy=Rebel&map=KUAT
# http://localhost:8377/play.html?mode=land
npm run wasm   # solo si cambia wasm/*.ts
```
