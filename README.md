# Taller de skins para MHGU

Un editor web para cambiarles los colores y la forma a las armas y armaduras de *Monster Hunter Generations Ultimate*. Abres la carpeta de tu juego, eliges una pieza, la ves en 3D, la retocas y descargas un mod listo para usar.

**[Abrir el taller](https://47tho.github.io/taller-mhgu/)**: funciona en el navegador, sin instalar nada.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/captura-oscuro.png" />
  <img src="docs/captura-claro.png" alt="El taller con una espada y un escudo de ejemplo: el rojo del escudo se ha cambiado por azul." />
</picture>

## Qué hace

- **Lee el juego desde el navegador.** Abre los archivos originales (modelos, texturas y nombres) sin convertir nada antes. No sube nada: en la versión publicada, el propio navegador tiene prohibido conectarse a ningún sitio.
- **Sabe de qué colores está hecha cada pieza.** Mira la superficie del modelo, saca una paleta de hasta cinco colores y deja cambiar cada uno por separado, sin perder las luces, las sombras ni las vetas pintadas.
- **Parte de lo que ya llevas puesto.** Si tienes mods, empieza por la textura que el juego usa de verdad; por ejemplo, la de un pack HD.
- **Enseña las armaduras teñidas, como en el juego.** El juego les pone un pigmento encima. Aquí ves el de fábrica, pruebas los doce del menú o cualquier otro y, si quieres que se vean siempre tus colores, haces que el juego no la tiña.
- **Cambia la forma.** Alarga una hoja, agranda un escudo, engorda unas hombreras u oculta una capa. Puedes hacerlo con la parte entera o pulsar en el modelo y cambiar solo una de sus piezas.
- **Va y vuelve de Blender.** Descargas el modelo con sus texturas y su esqueleto, le añades o le quitas lo que quieras y lo vuelves a poner. El taller rehace el archivo del juego.
- **Acepta tu propio dibujo.** Descargas la textura, la pintas en el programa que quieras y la vuelves a poner.
- **Crea mods pequeños.** Llevan solo lo que has cambiado, así que conviven con otros mods y no reparten el resto del juego.

Funciona con el port de PC, [MHGURecomp](https://github.com/morerokk/MHGURecomp). En él encuentra más de dos mil armas y armaduras, con sus nombres en español.

## Pruébalo

Entra en <https://47tho.github.io/taller-mhgu/>. Para probarlo no necesitas el juego: al entrar hay equipo de ejemplo, hecho para este proyecto, con el que funciona todo.

Con tu copia del juego, pulsa **Elegir la carpeta** y elige la que contiene `mhgurecomp.exe`. En Chrome, Edge y Opera la recuerda para la próxima vez.

Para usar un mod, descomprime el ZIP y copia la carpeta que lleva dentro en la carpeta `mods` del juego.

### En tu ordenador

Hace falta [Node](https://nodejs.org) 22.18 o posterior.

```sh
git clone https://github.com/47tho/taller-mhgu.git
cd taller-mhgu
npm install
npm run dev
```

Si PowerShell responde que la ejecución de scripts está deshabilitada, escribe `npm.cmd` en lugar de `npm`. Después, abre <http://localhost:5173>.

## Cambiar la forma

<img src="docs/captura-forma.png" alt="El modo «Forma» con la espada de ejemplo: la hoja se ha alargado y ensanchado, y un contorno discontinuo marca que es la pieza elegida." />

El juego guarda cada modelo de una vez, sin decir qué es la hoja y qué la guarda. El taller lo averigua mirando qué triángulos se tocan, y así deja elegir cada pieza con un clic. Los retoques mueven los puntos que ya existen, sin añadir ninguno, y las sombras los siguen.

## Cómo está hecho

TypeScript, React y three.js. No hay servidor: todo ocurre en la página.

| Carpeta | Qué hay |
| --- | --- |
| `src/formats` | Leer y escribir los formatos del juego: archivos `.arc`, texturas, modelos, materiales y textos. |
| `src/game` | Dónde está cada cosa: el catálogo, qué mods están activos y cómo se abre una pieza. |
| `src/skin` | La paleta, el cambio de color y de forma, deshacer y rehacer, y la creación del mod. |
| `src/viewer` | El visor 3D y las miniaturas. |
| `src/app`, `src/components` | La pantalla. |
| `src/demo` | El equipo de ejemplo, que se fabrica en memoria con los mismos formatos que el juego. |

- [Guía para modificarlo](docs/guia.md): por dónde empezar, un ejercicio completo e ideas para seguir.
- [Formatos del juego](docs/formatos.md): cómo son por dentro los archivos de MHGU.

`npm test` pasa las pruebas. Si `.env.local` dice dónde está tu juego (hay un ejemplo en `.env.example`), también las pasa contra él.

Con cada cambio, GitHub [pasa las pruebas y publica la web](.github/workflows/web.yml). Si algo falla, la web se queda como estaba.

## Estado

Es la versión 0.3 ([cambios](CHANGELOG.md)), más el apartado de Blender, que todavía no se ha probado dentro del juego. Está probado con MHGU 1.4.0 y MHGURecomp 0.23.5, en Edge. Firefox y Safari no dejan abrir una carpeta de la misma forma; para ellos hay un modo alternativo, todavía sin probar en esos navegadores.

Los modelos con la forma cambiada se han probado dentro del juego con una espada y escudo y dos armaduras, solo con el cuerpo de hombre y fuera de las cacerías. El juego los carga y siguen bien al cuerpo; una de las armaduras, comparada lado a lado, se ve igual que en el taller. No se sabe si un arma más larga llega más lejos al golpear; lo normal es que solo cambie el aspecto.

El taller parte de lo que se ve en el juego, con tus mods puestos. Si ya instalaste un mod hecho aquí y vuelves a cambiar la misma pieza, los cambios se suman a los que ya lleva: para empezar de cero, desactívalo antes en el juego.

El visor no enseña la cabeza del cazador ni los reflejos: las partes muy brillantes se ven más oscuras que en el juego.

## Avisos

Proyecto de aficionados, sin relación con Capcom. *Monster Hunter* es una marca de Capcom. Aquí no hay ningún archivo del juego: necesitas tu propia copia.

Si tu skin parte de las texturas de otro mod, el taller te lo dice al crearla. Pide permiso a su autor antes de publicarla. Un modelo con la forma cambiada sigue siendo de Capcom: también te lo recuerda.

El código tiene licencia [MIT](LICENSE). La letra es [Archivo](https://github.com/Omnibus-Type/Archivo), con licencia OFL.

Para entender los formatos ayudaron mucho [MHGU_Workshop](https://github.com/Daozaa/MHGU_Workshop), [arcBarber](https://gamebanana.com/tools/24820) y [mt-framework-blender](https://github.com/axestyra/mt-framework-blender).
