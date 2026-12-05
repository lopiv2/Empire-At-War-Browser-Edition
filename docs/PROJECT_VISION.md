# VISIÓN DEL PROYECTO — GALACTIC SANDBOX RPG

> Documento vivo del HITO 0. No implementa nada. Solo fija el norte.
> Basado en auditoría real del repo `Empire-At-War-Browser-Edition` (rama `main`, commit `b3283bb` a 05/12/2026).

## 1. Qué somos

Un **fork evolutivo** de Empire at War: Browser Edition (motor
JavaScript + Three.js que lee los datos originales del juego — MEG,
XML, ALO/ALA, TED, Lua — y ya ejecuta escaramuzas espaciales,
terrestres, Galactic Conquest y multijugador con lockstep).

No reescribimos el motor. Lo **conservamos** y añadimos capas RPG /
sandbox como módulos independientes y desactivables.

Referencias conceptuales (no copiar assets ni código):

- **X4: Foundations** → economía simulada, estaciones, rutas, facciones autónomas.
- **SpaceBourne 2** → progresión RPG, pilotaje, exploración, misiones libres.
- **EaW: Galactic Conquest** → control territorial, flotas, invasiones (ya existe en `public/js/game/galactic*.js`).
- **Battlefront** → participación directa en batalla (ya existe prototipo: `shooter.js` terrestre + `spaceshooter.js` espacial).

## 2. Fantasía del jugador

> Empiezas como piloto sin recursos. Terminas como comerciante,
> cazarrecompensas, pirata, empresario, comandante o gobernante.
> La galaxia sigue viva hagas lo que hagas.

Pilares:

1. **Libertad de rol** — sin campaña lineal obligatoria.
2. **Galaxia persistente** — facciones con economía, diplomacia, guerras.
3. **Consecuencia** — batallas tácticas ↔ control territorial ↔ economía ↔ misiones.
4. **Progresión RPG** — personaje, nave(s), reputación, propiedades.
5. **Exploración** — planetas visitables con terreno determinista por semilla.

## 3. Lo que NO haremos

- No migrar a Unity / otro motor.
- No exigir WebGPU (solo mejora opcional; base = WebGL).
- No romper modos originales (skirmish space/land, GC, multi).
- No usar datos falsos / placeholders como si fueran sistemas reales.
- No añadir dependencias pesadas sin justificar.

## 4. Estado actual (HITO 0)

- Repo clonado de `https://github.com/Glenn332/Empire-At-War-Browser-Edition`.
- Remotos: `upstream` = original. `origin` = pendiente (crear fork en cuenta del desarrollador).
- `npm install` OK (14 paquetes). `node tools/test-module-graph.mjs` OK (381 módulos).
  `node tools/run-tests.mjs --without-game` OK (52 passed, 0 failed).
- Sin `SWR_GAME` (sin copia del juego original) solo se verifica modo estático.
  Para juego completo se necesita `Star Wars Empire at War - Gold Pack` en `../Star Wars Empire at War` o `SWR_GAME=<ruta>`.

## 5. Criterio de éxito del sandbox

El proyecto tiene éxito cuando un jugador puede, sin scripts guionizados:

1. Despegar / aterrizar (o transicionar vía UI existente),
2. Viajar entre planetas,
3. Comerciar con precios que reflejan oferta/demanda real,
4. Aceptar una misión generada del estado galáctico,
5. Participar directamente en una batalla que cambia el mapa galáctico,
6. Guardar/cargar todo y continuar días después.

Cada hito posterior debe acercar uno de estos pasos sin romper el punto 3 de §3.
