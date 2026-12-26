import type { Lab } from './lab.ts';

/** Tono, en grados de OKLab, en el que empieza cada color. */
const HUES: [from: number, name: string][] = [
  [0, 'rosa'],
  [12, 'rojo'],
  [42, 'naranja'],
  [78, 'amarillo'],
  [115, 'verde'],
  [168, 'turquesa'],
  [215, 'azul'],
  [285, 'morado'],
  [328, 'rosa'],
];

/** Nombre de un color, para no depender solo de verlo (y para los lectores de pantalla). */
export function colorName([L, a, b]: Lab): string {
  const chroma = Math.hypot(a, b);
  if (chroma < 0.03) {
    if (L < 0.27) return 'negro';
    if (L > 0.93) return 'blanco';
    return L < 0.48 ? 'gris oscuro' : L > 0.78 ? 'gris claro' : 'gris';
  }
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  let name = HUES.findLast(([from]) => hue >= from)![1];
  // Los naranjas y amarillos apagados tienen nombre propio.
  if (name === 'naranja' && (L < 0.58 || chroma < (L < 0.68 ? 0.115 : 0.09))) name = 'marrón';
  if (name === 'amarillo' && chroma < 0.09) name = L > 0.62 ? 'beige' : 'marrón';
  const shade = L < 0.4 ? ' oscuro' : L > 0.8 ? ' claro' : '';
  return name + shade;
}
