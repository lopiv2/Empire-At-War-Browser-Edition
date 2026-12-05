# AUDITORÍA DE TERRENO PLANETARIO (TED → runtime)

> Objetivo del prompt: ¿qué se puede reutilizar para exploración planetaria a pie?
> Método: lectura de `public/js/ted.js` (557 lín.), `public/js/game/terrain.js` (1195 lín.),
> `public/js/game/landsurface.js` (125 lín.), `landcollide.js`, `landpath.js`, `wasm/*.ts`.
> Sin `.TED` real a mano (sin `SWR_GAME`); conclusiones solo de código, no de inspección visual.

## 1. Formato TED (parseo)

**Archivo**: `public/js/ted.js`

- `parseMapHeader(buffer)`: `kind` (1=land, 2=space), `players`, `textId`, `planet`, `tag`, `custom`. Control maps por tag.
- `parseMapMarkerHeader / parseMapLayoutHeader`: marcadores + `extent` (mini tipo 0).
- `parseTED(buffer)`:
  - `0x00` → `textId/planet`.
  - `0x103` → `min/max/playMin/playMax` (límites land guardados aparte).
  - `0x06` (depth≥2) → `parseEnvironment` (lista `envs`, ver §4).
  - `0x08` → `activeEnv` índice (ignorado salvo guardado; se elige aleatorio por `startEnvironment`).
  - `0x101` → `parseTerrain` (§2).
  - `0x10A` → `passability` grid (ver §3).
  - `0x10B` → `parseZones` (zonas + celdas + links con flags).
  - `0x44C` → `parseObject` (id, crc→`db.typesByCrc`, owner, pos, rot, scale, hint).
- `parseZones`: `{index,name,x,y,z,cells:Uint32Array,props,links:[{to,flags}]}`. Resuelve ids→índices.
- `parseObject`: solo devuelve si `crc` existe en DB (descarta basura).
- `loadMap(name)`: `fetchBinary(mapPath)` → `parseTED`. Soporta mapas dinámicos (`registerDynamicMaps`, p. ej. sandbox).
- `startEnvironment/pickEnvironment`: entorno aleatorio (`Math.random()` o `environmentRoll(seed)` en multi), saltando `Cinematic`; guardado conserva `environment`.

**Conclusión**: el cargador es completo y reutilizable tal cual para mapas authored. Para procedural necesitaremos un **constructor sintético** que fabrique el objeto `map.terrain` con la misma forma (ver §6).

## 2. Terreno: datos en memoria

**Función**: `parseTerrain(r,c)` en `ted.js:388-472`.

```js
t = { size, width, depth, heights:Float32Array(n*n), layerIndex:Uint8Array, shade:Uint8Array,
      layers:[{texture,bump,tile,turn,tilt,diffuse,specular,kind,hole,shininess}], water, clouds, passability }
```

- `width/depth` (minis 0/1). Mapas no cuadrados (ej. 311×342) se encajan en cuadrado `n=max(w,d)` repitiendo última fila/columna.
- Grid tipo 5: por celda 4 bytes → `heights[i] = int16 *25/512` (≈0.0488 u por paso), `layerIndex=byte2`, `shade=byte3`. Si todo shade es 0/255 → rellena 254.
- `layers` (chunk tipo 2→3): minis 6 `shininess`, 7 `tile` (default 215), 8 `turn`, 9 `tilt`, 10 `diffuse`, 11 `specular`, 20 `kind` (superficie gameplay), 12 `texture`, 19 `bump`, 35 `hole` (no dibujar).
- `water`: minis 22 `mode`, 21 `level`, 23 `reflect`, 24 `bend`, 25 `bendUnder`, 32 `tintAlpha`, 26 `tint`, 27 `glint`, 29/30/31 texturas, 33 `fade`, 34 `least` + ripples (chunk 7/8: tile/turn/speed/heading). `on = mode===1`.
- `clouds`: textura + `tile` (500) + `drift [5,5,0]`.

**Reutilización**: si generamos `heights/layerIndex/shade/layers/water` procedurales con igual esquema, todo el render/colisión/pathfinding funciona sin cambios.

## 3. Passability / superficies / colisión / altura

- `parseTED` convierte passability cruda (`width*depth` u32, columnas X) a `grid n*n`, rellenando con `OUTSIDE_MAP=256`.
- `game/landsurface.js`:
  - `SURFACES[17]` (default, grass, dirt, snow, water, concrete, mud, ice, lava, ..., good/high/slow/damage/infantry_ground).
  - `surfaceAt(T,x,y)`: si `heightAt < water.level - 0.5` → superficie agua; si no, `layers[layerIndex[cell]].kind`.
  - `surfaceEffect()`: mods (defensa/daño/vista/alcance/velocidad), daño quemado + delay, por `SurfaceFX_Name` del tipo. Cache por tipo.
  - `surfaceStatus/surfaceLight`: tintes e iconos (`Good_Ground_Color_Tint`...).
- `game/terrain.js:heightAt(t,x,y)`:
  - Bilineal sobre `heights` (`CELL=20` u por celda).
  - `+ dig` (cráteres `terraindig.js:DigMesh/craterFor`, grid fino `D.m/D.cell/D.a`).
  - `padTop` (techos caminables: rocas Battlefront `rockTop`, pads `PAD_TOPS cell=10` en `shooter.js`).
  - Verificado: colinas/rampas de roca son suelo; pads sobreelevan.
- `game/landcollide.js`: clases `UnitCollisionClass` (0..9), `collides/terrainRound/tickCollisions`, constantes (`MinimumStoppedVsStoppedOverlapCoefficient`, `DynamicLandComplexityQuota=100`...). Respeta `TERRAIN.STEEP|WATER` (`landtables.js`).
- `collmesh.js`, `hitgrid.js`: proxies de modelos vs cajas.

**Reutilización**: `heightAt` + `surfaceAt` + `collides` son la API de gameplay. No tocar; el generador procedural solo debe producir datos que estas funciones entiendan.

## 4. Materiales / agua / cielo / niebla

**Archivo**: `game/terrain.js:102-...`, `buildTerrain(t)`, `buildWater(t)`, `drawSky`, `skyMaterial`.

- `texturePlanes(L)`: ejes UV desde `tile/tilt/turn` (`k=1/tile`).
- Dos caminos:
  1. **Efecto vanilla** (`effectGround`): un pass por layer en orden, blending por `blendTexture` (alpha opaco en vértices de esa layer + celdas cuya layer más baja es esa), `gameEffectMaterial(alphaBlendedEffect(...))` con `diffuseTexU/V`, `blendTexScale/Offset`, colores y `shininess`. Transparente=false, CustomBlending SrcAlpha/OneMinusSrcAlpha, depthWrite=true.
  2. **ArrayTexture** (`arrayTexture`): `SLOTS=64`, `TILE=512`, `Texture2DArray` DXT5 con mipmaps (convierte DXT1→5, duplica hasta 512, `flatBlocks` si falta). Shader `VERT/FRAG` con `layers/corner/shade`, mezcla hasta 4 layers por quad, bump, specular, niebla (`fogTexture`), nubes (`cloudAt`), sol/sombras (`shadowMap`), glow/oclusión.
- Sombras: `shadowMap` + `shadowMatrix`, `shadowOn/shadowTexel`. Opcional.
- Agua: `buildWater` (reflect/bend/tint/glint/ripples/fade). Nubes: `tile/drift`.
- Cielo: `drawSky(renderer, sky, eye)` + `env.lights[3]` (color×intensidad, dir yaw/pitch), `ambient`, `shadow` color, `fog{on,start,end,color}`, `weather` string (p. ej. lluvia Endor), `skydomes` (tipos con `Space_Model_Name`), `landSkies` (con `Land_Model_Name`), `skyAngles`.
- Niebla de guerra: `fogTexture/paintFog(t, eyes, remember, dt, regrow=6)` — grid `m=ceil(size/2)`, `seen` persistente, `light` decae en 6s. `mix(0.3,1,seen)`.

**Reutilización**: material vanilla y array-texture sirven para terreno procedural si generamos `layers` con texturas existentes (no nuevas). Agua/nubes/cielo se parametrizan por planeta (temperatura/clima → paleta + `water.level` + `weather`).

## 5. Objetos / vegetación / zonas

- Objetos TED → `map.objects[]` → colocación RTS (`land.js:placeRotation`, `LandWorld`), con `owner/scale/hint`.
- Sin sistema dedicado de vegetación/instancing en terreno: decor es vía objetos + `landinstances.js`/`instances.js` (instancing genérico de modelos) + partículas/clima (`particleweather.js`, `weatherlightning.js`).
- Zonas (`parseZones`) → `landzones.js`, pathfinding de alto nivel + IA (`LandPaths`, `airoute.js`).
- Marcadores Lua (`parseMapMarkerHeader`) → scripts (`landscripts.js`, `ScriptHost`).

**Gap para exploración**: no hay scatter procedural de rocas/plantas ni LOD. Habrá que crear `planet-explore/scatter.js` sobre `instances.js` (instancing ya existe para unidades, reutilizable).

## 6. División en bloques vs streaming (hallazgo clave)

- `terrain.js:BLOCK=16`, `blocksOf(w)=max(1,w>>2)^2` se refiere a **bloques de compresión DXT** (4×4 texels), NO a chunks de mundo.
- `buildTerrain` construye **una malla gigante** (`count=n*n` vértices) + **anillo exterior** (`apronGrid`: espeja bordes, `APRON={near:6,grow:1.28,reach:700,horizon:2000,flat:0.55}`) para horizonte sin acantilado.
- **No hay**: frustum chunks, carga/descarga por distancia, LOD geométrico, workers de generación, compresión streaming. `frustumCulled=false` en apron; terreno entero siempre en memoria/GPU.
- Pathfinding WASM (`pathsearch.ts`) opera sobre grid completo; `LandPaths` no pagina.
- Tamaños típicos: si `n≈256`, `256²=65k` vértices OK; planeta procedural ingenuo de `2048²` = 4M vértices = inviable. **Obligatorio chunking para HITO 2/3.**

## 7. Propuesta de reutilización (para HITO 2, no implementar ahora)

1. **Fase A (sin tocar motor)**: generador `makePlanetTerrain(seed, params)` que devuelva `t` compatible (`size=n≤256`, `heights`, `layerIndex`, `layers` con texturas vanilla, `water`, `passability` derivada de pendiente/agua). Cargar vía `LandWorld` sintético + `Shooter` a pie. Dos biomas prueba (ej. desierto/nieve) solo cambiando paleta layers + `water.level`.
2. **Fase B (streaming)**: nuevo `planet-explore/chunks.js`: divide `n` grande en chunks (ej. 64×64 celdas), `buildTerrainChunk()` reutilizando `quadLayers/texturePlanes/heightAt`, LOD por distancia (2-3 niveles), `InstancedMesh` para rocas/vegetación, generación en Worker (nuevo, no tocar `pathworker`), pool y evicción LRU. Colisión/path locales por chunk + `heightAt` global.
3. **No hacer**: planetas esféricos, transición orbital continua, voxel. Plano local + skybox por planeta es suficiente (coherente con motor: mapas planos + skydome).
4. **Riesgos**: memoria GPU (array texture 64 slots), determinismo (semilla → `seededRandom` como en `shooter.js:38`, no `Math.random`), colisión con objetos scatter (extender `landcollide`, no duplicar), agua/clima por bioma.

## 8. Archivos / funciones de referencia (ancla)

- `public/js/ted.js`: `parseTED:252`, `parseTerrain:388`, `parseZones:331`, `parseObject:474`, `parseEnvironment:204`, `loadMap:532`, `startEnvironment:521`, `OUTSIDE_MAP=256`.
- `public/js/game/terrain.js`: `CELL=20:7`, `heightAt:224`, `buildTerrain`, `apronGrid:338`, `effectGround:465`, `arrayTexture:204`, `paintFog:284`, `buildWater`, `drawSky`.
- `public/js/game/landsurface.js`: `surfaceAt:38`, `surfaceEffect:99`, `SURFACES`, `WATER_GAP=0.5`.
- `public/js/game/landcollide.js`: `collides`, `terrainRound`, `tickCollisions`, `collisionClass`.
- `public/js/game/landpath.js`: `LandPaths`; `wasm/pathsearch.ts`, `wasm/landpose.ts`.
- `public/js/game/terraindig.js`: `DigMesh`, `craterFor`.
- `public/js/game/land.js`: `LandWorld`, `placeRotation`.
- `public/js/game/shooter.js`: `Shooter`, `seededRandom:38`, `PAD_TOPS`, `heightAt` uso.
- `public/planet-audit.html`, `public/js/game/landaudit.js`: harness de auditoría existente (reutilizar para tests de terreno).
