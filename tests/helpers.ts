import type { Picture } from '../src/formats/bytes.ts';

/** Imagen de prueba con degradados suaves y una esquina de otro color. */
export function sample(width: number, height: number, alpha = 255): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const corner = x < width / 4 && y < height / 4;
      data.set(corner ? [40, 90, 200, alpha] : [60 + (150 * x) / width, 40 + (90 * y) / height, 50, alpha], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** Diferencia media por canal de color, de 0 a 255. */
export function colorError(a: Picture, b: Picture): number {
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) if (i % 4 !== 3) sum += Math.abs(a.data[i] - b.data[i]);
  return sum / (a.width * a.height * 3);
}

export const alphaOf = ({ data }: Picture): number[] => Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3]);
