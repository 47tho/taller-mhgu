# Guía para modificar el taller

Esta guía es para cuando quieras cambiar algo y no sepas por dónde empezar.

## Lo de todos los días

```sh
npm run dev        # abre el taller y recarga solo al guardar
npm test           # pasa las pruebas
npm run typecheck  # revisa los tipos
npm run lint       # revisa el estilo
npm run build      # prepara la versión para publicar, en la carpeta dist
```

Copia `.env.example` como `.env.local` y pon en `MHGU_DIR` la carpeta de tu juego. Así, `npm run dev` la abre sola en cada recarga y `npm test` prueba también con el juego de verdad: abre una pieza de cada tipo, la pinta, crea el mod y comprueba que se vuelve a leer bien. Ese archivo se queda en tu ordenador; git lo ignora.

## Subir un cambio

```sh
git add -A
git commit -m "Qué has cambiado"
git push
```

GitHub pasa las pruebas y, si todas van bien, actualiza <https://47tho.github.io/taller-mhgu/> en un par de minutos. Lo ves en la pestaña **Actions** del repositorio. Si alguna falla, la web se queda como estaba.

Las pruebas con el juego de verdad solo se hacen en tu ordenador, porque GitHub no lo tiene. Antes de subir, pasa `npm test`.

## El viaje de una skin

Todo el programa es este recorrido. Si sabes en qué paso está lo que quieres tocar, ya sabes qué archivo abrir.

1. **Eliges la carpeta** (`src/app/folder.ts`). El resto del programa no sabe si los archivos vienen del disco, del servidor de desarrollo o de la memoria: solo ve un `GameSource` (`src/game/source.ts`).
2. **Se hace la lista** (`src/game/catalog.ts`) con las tablas del juego: qué modelo usa cada arma, cómo se llama y, en las armaduras, de qué color sale teñida.
3. **Se abre la pieza** (`src/game/item.ts`). `src/game/mods.ts` junta el archivo del juego con los de tus mods, en el mismo orden que el juego, para partir de lo que se ve de verdad.
4. **Se saca la paleta** (`src/skin/palette.ts`): miles de puntos de la superficie, agrupados por colores parecidos.
5. **Pintas o cambias la forma.** Cada cambio es una acción de `src/skin/edits.ts`. No se guarda la imagen pintada ni el modelo cambiado, sino la receta: qué texturas o modelos, y qué cambios.
6. **Se calcula la textura** (`src/skin/color.ts`) **o la forma** (`src/skin/shape.ts`), y el visor la enseña (`src/viewer/stage.ts`).
7. **Se crea el mod** (`src/skin/export.ts`): la textura se comprime como las del juego y se mete en un ZIP. Si una armadura va sin pigmento, también su archivo de materiales, y si le has cambiado la forma, su modelo (`src/formats/reshape.ts`).

## Quiero cambiar…

| Qué | Dónde |
| --- | --- |
| Los grises, los márgenes o el tamaño de la letra | `src/styles/tokens.css` |
| Los textos de la pantalla | El componente que los enseña, en `src/components` |
| Los controles de «Todos los colores a la vez» | `src/components/AdjustAll.tsx` y `src/skin/color.ts` |
| Lo que va y viene de Blender | `src/blender/export.ts` y `src/blender/import.ts`. El archivo del juego lo rehace `src/formats/rebuild.ts` |
| Los controles de la forma | `CONTROLS`, en `src/components/ShapePanel.tsx`, y `toStep`, en `src/skin/shape.ts` |
| Cuánto se puede agrandar | `factorOf`, en `src/skin/shape.ts` |
| Cuántos colores tiene la paleta | `MAX_TONES`, en `src/skin/palette.ts` |
| Lo suave que es el paso de un color a otro | `SOFTNESS`, en `src/skin/color.ts` |
| Cómo se llama cada color | `src/skin/names.ts` |
| Los tonos de armadura y sus nombres | `PIGMENTS`, en `src/game/pigments.ts` |
| La luz o el ángulo del visor | `addLights`, en `src/viewer/stage.ts`, y `VIEW`, en `src/viewer/pose.ts` |
| El texto del `LEEME.txt` del mod | `readme`, en `src/skin/export.ts` |
| El equipo de ejemplo | `src/demo/gear.ts` |

## Ejercicio: un control de temperatura

Vas a añadir un control que haga la pieza más fría (azulada) o más cálida (anaranjada). Son dos archivos y unos diez minutos.

**1. Di que el ajuste existe.** En `src/skin/color.ts`, añade el campo a `ColorChange`:

```ts
  /** De -100 (plano) a 100. */
  contrast: number;
  /** De -100 (frío) a 100 (cálido). */
  warmth: number;
```

Pasa `npm run typecheck`. Se queja de que a `NO_CHANGE` le falta `warmth`. Es la forma cómoda de trabajar aquí: cambias un tipo y TypeScript te lleva a los sitios que quedan por arreglar.

**2. Ponlo a cero y tenlo en cuenta.** Justo debajo:

```ts
export const NO_CHANGE: ColorChange = { tones: {}, hue: 0, saturation: 0, light: 0, contrast: 0, warmth: 0 };

const isGlobalNeutral = (change: ColorChange): boolean =>
  !change.hue && !change.saturation && !change.light && !change.contrast && !change.warmth;
```

**3. Aplícalo a los píxeles.** Los colores se calculan en OKLab, que separa la claridad (`L`) del color: `a` va de verde a rojo y `b` de azul a amarillo. Más cálido es subir `b` y un poco `a`. En `globalTransform`:

```ts
  const contrast = 1 + change.contrast / 100;
  const warmth = change.warmth / 400;
  return (L, a, b, out) => {
    out[0] = Math.max(0, (middle + (L - middle) * contrast) * gain);
    out[1] = a * cos - b * sin + 0.3 * warmth * out[0];
    out[2] = a * sin + b * cos + warmth * out[0];
  };
```

Se multiplica por la claridad para que el negro siga siendo negro.

**4. Haz también el camino de vuelta.** Cuando eliges un verde, tiene que verse ese verde aunque la temperatura esté movida. De eso se encarga `toneFor`, que deshace los ajustes:

```ts
export function toneFor([L, shownA, shownB]: Lab, change: ColorChange): Lab {
  const warmth = change.warmth / 400;
  const a = shownA - 0.3 * warmth * L;
  const b = shownB - warmth * L;
  // …el resto sigue igual
```

**5. Enséñalo.** En `src/components/AdjustAll.tsx`, una línea más en `CONTROLS`:

```ts
  { key: 'warmth', label: 'Temperatura', limit: 100 },
```

Guarda y mira el taller: el control ya está, y con él deshacer, rehacer y el mod, sin tocar nada más. Para terminar, copia en `tests/skin.test.ts` la prueba «el color elegido es el que se ve», ponle `warmth: 40` y comprueba que pasa.

## Antes de tocar, conviene saber

- **La transparencia no es transparencia.** En casi todas las piezas, ese canal de la textura guarda el brillo del metal. Por eso se conserva siempre tal cual, y por eso el PNG que descargas sale opaco.
- **En una armadura, lo que ves no es solo la textura.** El juego multiplica algunas partes por el pigmento (`src/game/pigments.ts`), y el visor hace lo mismo. La textura que se guarda en el mod es siempre la de debajo, sin teñir.
- **El visor no dibuja los reflejos.** Las partes que brillan mucho, como las mangas de Yukumo, se ven más oscuras en el taller que en el juego. El color que se guarda es el correcto.
- **Los cambios no se modifican, se sustituyen.** `Edits` son cuatro listas que nunca se tocan, la de texturas cambiadas, la de piezas sin pigmento, la de modelos con otra forma y la de modelos de Blender: cada acción crea otras. Gracias a eso, deshacer es volver a las anteriores y React sabe qué ha cambiado.
- **La forma se calcula una sola vez para todo.** El visor y el archivo usan la misma cuenta (`bend`, en `src/skin/shape.ts`). Si añades un control ahí, el mod ya lo lleva.
- **De Blender vuelven los nombres, y poco más.** Cada pieza se reconoce por lo que lleva entre corchetes su material, como `[one150:3]`: el archivo y su puesto en él. Por eso lo nuevo tiene que usar uno de esos materiales. Lo que vuelve igual no se toca: conserva los bytes del juego.
- **Cada pieza crece desde su sitio.** La hoja se alarga desde la guarda y no desde su centro, porque el punto que no se mueve es el más cercano a la mano. En una armadura, el más cercano al centro de esa parte.
- **La interfaz es gris a propósito.** El ojo juzga un color por los que tiene al lado. Con un marco azul, elegirías mal los naranjas.
- **La lista solo dibuja las filas que se ven** (`src/app/use-visible-rows.ts`). Con las dos mil a la vez, cada movimiento de un control las repasaba todas y la pantalla iba a tirones.
- **No subas archivos del juego.** `.gitignore` deja fuera los `.arc` y los `.zip`. Para enseñar el proyecto, usa el equipo de ejemplo.

## Ideas para seguir

De la más corta a la más larga.

1. **Instalar el mod sin ZIP.** `showDirectoryPicker` también puede pedir permiso para escribir (`mode: 'readwrite'`). Sería un segundo botón junto a «Descargar» que copie la carpeta directamente en `mods`. Avisa antes si ya existe una con ese nombre.
2. **Guardar borradores.** Como un cambio es una receta y no una imagen, ocupa muy poco. Se puede guardar en IndexedDB, donde ya se guarda la última carpeta (`src/app/folder.ts`), y ofrecerlo al volver.
3. **Pintar encima del modelo.** Al hacer clic, `Stage` ya sabe qué píxel de la textura has tocado. Un pincel es repetir eso mientras arrastras y pintar en el dibujo propio.
4. **Ponerle cabeza al cazador.** Con un casco abierto se ve el cuello vacío. La cara y el pelo están en `arc/player/com/m/m_face000.arc` y `m_hair000.arc`, y `src/formats/model.ts` ya los lee. El pelo viene por mechones: los 12 bits bajos de la posición 4 de cada malla dicen a cuál pertenece. Falta averiguar cuáles esconde cada casco; la pista es la posición 120 de su ficha en `armorSeriesData`.
5. **Equipos con permisos.** Cuentas, equipos y papeles: quien administra invita y borra, quien edita crea skins y quien mira solo las descarga. Con Supabase bastan tres tablas (`teams`, `members` con el papel de cada persona y `skins`) y reglas de acceso por fila que comprueben el equipo y el papel. Al servidor sube solo la receta, nunca texturas del juego: cada persona la aplica sobre su propia copia.
6. **Editar los textos del juego.** `src/formats/text.ts` ya los lee. Falta escribirlos conservando el resto del archivo.
7. **Traer también las texturas de Blender.** `src/blender/import.ts` lee solo las mallas. Las imágenes vienen en el mismo .glb: falta sacarlas y ponerlas como dibujo propio.
