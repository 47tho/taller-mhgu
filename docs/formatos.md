# Los formatos de MHGU por dentro

*Monster Hunter Generations Ultimate* usa MT Framework, el motor de Capcom, en su versión de Switch. Aquí está lo que el taller necesita saber de él. Los números son *little-endian* y las posiciones se cuentan en bytes desde el principio del archivo o de la ficha.

Lo que falta por entender está sin poner, no inventado.

## Dónde está cada cosa

Dentro de `nativeNX`:

| Ruta | Contenido |
| --- | --- |
| `arc/weapon/wNN/MMM.arc` | Un arma. `NN` es la clase (de `00` a `14`, sin `05`) y `MMM` el modelo. |
| `arc/player/com/m/MMM/helm.arc` | Una pieza de armadura. `m` o `f` según el cuerpo; las piezas son `helm`, `body`, `arm`, `wst` y `leg`. |
| `loc/arc/resident.arc` | Las tablas: qué modelo usa cada arma y cada armadura. |
| `spa/arc/resident_spa.arc` | Los nombres en español. Cada idioma tiene el suyo. |

## `.arc`: el contenedor

Código: `src/formats/arc.ts`.

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 4 bytes | `ARC` y un cero |
| 4 | u16 | Versión: 17 |
| 6 | u16 | Cuántos archivos lleva |
| 12 | 80 bytes por archivo | Las fichas |

Cada ficha:

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 64 bytes | Nombre interno, con barras de Windows y sin extensión: `weapon\w01\one150\one150_BM` |
| 64 | u32 | Tipo de archivo |
| 68 | u32 | Tamaño comprimido |
| 72 | u32 | Tamaño real en los 29 bits bajos; los 3 altos son marcas del motor, que hay que conservar |
| 76 | u32 | Dónde empiezan los datos, comprimidos con zlib |

El juego empieza los datos en un múltiplo de 32 KB (`0x8000`).

El tipo son los 31 bits bajos del JAMCRC (un CRC-32 sin la inversión final) del nombre de la clase en el motor:

| Clase | Tipo | Contenido |
| --- | --- | --- |
| `rTexture` | `241f5deb` | Textura |
| `rMaterial` | `2749c8a8` | Materiales |
| `rModel` | `58a15856` | Modelo 3D |
| `rGUIMessage` | `242bb29a` | Textos |

## TEX: texturas

Código: `src/formats/texture.ts`, `blocks.ts` y `swizzle.ts`.

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 4 bytes | `TEX` y un cero |
| 8 | u32 | Bits 0-5: cuántos tamaños (*mipmaps*). Bits 6-18: ancho. Bits 19-31: alto |
| 12 | u32 | Bits 8-15: formato de los píxeles |
| 16 | u32 | Tamaño de los datos |
| 20 | u32 por tamaño | Dónde empieza cada uno, contando desde el final de esta tabla |

| Formato | Píxeles |
| --- | --- |
| 7 | RGBA, 8 bits por canal |
| 19 y 20 | BC1 |
| 23 y 24 | BC3 |
| 25 | BC4 (un solo canal; lo usan las texturas acabadas en `_BM+A`) |

Los píxeles no van por filas, sino en las baldosas de la Switch: bloques de 64 bytes × 8 filas, apilados en columnas de 16. La columna se parte por la mitad, hasta quedarse en 1, mientras la imagen quepa.

La textura de color de cada pieza acaba en `_BM`. En los materiales opacos, su canal de transparencia guarda el brillo.

## MRL: materiales

Código: `src/formats/materials.ts`. Va en el mismo `.arc` que su modelo y con el mismo nombre.

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 4 bytes | `MRL` y un cero |
| 8 | u32 | Cuántos materiales |
| 12 | u32 | Cuántas texturas |
| 20 | u32 | Dónde empiezan las texturas: fichas de 76 bytes, con el nombre en la posición 12 |
| 24 | u32 | Dónde empiezan los materiales: fichas de 60 bytes |

Cada material:

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 4 | u32 | JAMCRC de su nombre. El nombre completo está en el modelo |
| 12 | u32 | Bits 12-31, mezcla con lo de detrás: `62b2d` opaco, `23baf` traslúcido, `d3b1d` suma luz |
| 24 | u32 | Bits 0-11: cuántas órdenes tiene |
| 28 | u32 | Con el bit `01000000`, la pieza se recorta por la transparencia. El umbral está en los bits 8-15 |
| 52 | u32 | Dónde empiezan sus órdenes |

Cada orden ocupa 12 bytes. Las que ponen una textura tienen un 3 en los 4 bits bajos del primer número; el segundo es qué textura (contando desde 1; el 0 es ninguna) y el tercero, el JAMCRC del hueco donde va. El de la textura de color es `cd06f371`.

## MOD: modelos

Código: `src/formats/model.ts`.

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 4 bytes | `MOD` y un cero |
| 4 | u16 | Versión: 212 |
| 6 | u16 | Cuántos huesos |
| 8 | u16 | Cuántas mallas |
| 10 | u16 | Cuántos materiales |
| 36 | u32 | Dónde empiezan los huesos |
| 44 | u32 | Dónde empiezan los nombres de los materiales, de 128 bytes cada uno |
| 48 | u32 | Dónde empiezan las mallas: fichas de 48 bytes |
| 52 | u32 | Dónde empiezan los vértices |
| 56 | u32 | Dónde empiezan los índices (u16) |
| 80 | 3 f32 | Esquina mínima de la caja que envuelve el modelo |

Cada malla:

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | u16 | En qué pasadas se dibuja. Sin el bit 0 no se ve: solo hace sombra o tapa lo de detrás |
| 2 | u16 | Cuántos vértices |
| 4 | u32 | Bits 12-23: su material |
| 10 | u8 | Cuánto ocupa cada vértice |
| 12 | u32 | Primer vértice |
| 16 | u32 | Desplazamiento dentro de los vértices |
| 20 | u32 | Formato del vértice |
| 24 | u32 | Primer índice |
| 28 | u32 | Cuántos índices |

En cada vértice, la posición son tres enteros de 16 bits al principio y la normal, tres de 8 bits en la posición 8. Las coordenadas de textura son dos números de 16 bits en coma flotante, y su sitio depende del formato: está en la tabla `LAYOUTS` del código.

Las posiciones van de 0 a 32767. Para tenerlas a su tamaño se multiplican por una escala y se les suma la esquina mínima. La escala es la longitud de la primera fila de la matriz inversa del primer hueso, dividida entre 32767. Las matrices inversas van detrás de los huesos (24 bytes cada uno) y de sus matrices normales (64 bytes cada una).

Los triángulos van en tiras, y `ffff` marca dónde acaba una.

## GMD: textos

Código: `src/formats/text.ts`.

| Posición | Tipo | Qué es |
| --- | --- | --- |
| 0 | 4 bytes | `GMD` y un cero |
| 24 | u32 | Cuántos textos |
| 32 | u32 | Cuánto ocupan |
| 36 | u32 | Cuánto mide el nombre del archivo |
| 40 | | El nombre, un cero y los textos, separados por ceros |

Cada arma tiene 6: nombre y descripción de su forma básica, la final y la perfecta. Cada serie de armadura tiene 10: los cinco nombres de sus piezas y las cinco descripciones.

## Las tablas

Código: `src/game/catalog.ts`. Las dos empiezan con 8 bytes, y en la posición 4 está cuántas fichas hay.

- **`table\weaponNNBaseData`**: el tamaño de la ficha cambia con la clase de arma y sale de dividir. En la posición 4 está el modelo (u16) y en la 6, el modelo al mejorarla.
- **`table\armorSeriesData`**: fichas de 127 bytes. En la posición 11 está el modelo (u16), en la 15 si la puede llevar un espadachín y en la 16, si la puede llevar un artillero.

## Cómo junta los mods MHGURecomp

Código: `src/game/mods.ts`.

1. Mira las carpetas de `mods`, menos las que empiezan por `_`. Dentro de cada una busca `romfs`, hasta tres niveles más abajo.
2. Sigue el orden de `mods/load_order.txt`: un nombre por línea, y `# off: nombre` para los desactivados. Los que no salen en la lista van después.
3. Si un mod trae `romfs/nativeNX/arc/…` o `romfs/nativeNX/partial/<nombre>/arc/…`, el juego no cambia el `.arc` entero: sustituye solo los archivos de dentro que coinciden en nombre y tipo.
4. Si dos mods cambian lo mismo, gana el último.

Por eso el taller crea archivos `partial`: llevan una sola textura y dejan en paz lo demás.
