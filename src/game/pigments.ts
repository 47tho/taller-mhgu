// El pigmento: el color con el que el juego tiñe algunas partes de una armadura. Cada una sale de fábrica con el suyo y
// en casa se puede cambiar («Cambiar tono armad.»). Lo que se ve es el color de la textura multiplicado por él.
import type { CatalogItem, Sex } from './catalog.ts';

export interface Pigment {
  name: string;
  color: string;
}

/** Multiplicar por blanco deja la textura como está. */
export const NO_PIGMENT = '#ffffff';

/** Los del menú del juego, en su orden y con sus nombres. */
export const PIGMENTS: Pigment[] = [
  { name: 'Rojo', color: '#c93036' },
  { name: 'Naranja', color: '#ff711e' },
  { name: 'Amarillo', color: '#ffec3b' },
  { name: 'Verde té', color: '#b0dd64' },
  { name: 'Verde', color: '#34766d' },
  { name: 'Índigo', color: '#3862cd' },
  { name: 'Púrpura', color: '#ba96e2' },
  { name: 'Morado', color: '#693249' },
  { name: 'Rosa', color: '#ff94a4' },
  { name: 'Gris', color: '#a19691' },
  { name: 'Blanco', color: '#e1feff' },
  { name: 'Negro', color: '#3d363e' },
];

const HEADER = 8;
const COLOR = 3;

/** Tabla de colores del juego: el 0 es «sin teñir», los 12 siguientes son los del menú y los demás, los de fábrica. */
export function readColors(table: Uint8Array): string[] {
  const colors: string[] = [];
  for (let at = HEADER; at + COLOR <= table.length; at += COLOR) {
    const rgb = [...table.subarray(at, at + COLOR)];
    colors.push(`#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`);
  }
  return colors;
}

/** El color con el que sale de fábrica una armadura. Puede ser distinto en hombre y en mujer. */
export const factoryPigment = ({ pigment }: CatalogItem, sex: Sex | null): string =>
  (sex && pigment[sex]) || NO_PIGMENT;
