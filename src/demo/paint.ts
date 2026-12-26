// Texturas del ejemplo, pintadas por código: metal, cuero, madera y tela.
import type { Picture } from '../formats/bytes.ts';
import type { Zone } from './shapes.ts';

export type Rgb = [number, number, number];
/** Color de un punto de la pieza: `u` da la vuelta a su alrededor y `v` va de un extremo al otro (de 0 a 1). */
export type Paint = (u: number, v: number) => Rgb;

/** Ruido fijo: la misma posición da siempre el mismo valor, entre 0 y 1. */
function grain(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Ruido suave, de manchas del tamaño de una unidad. */
export function noise(x: number, y: number): number {
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [ease(x - x0), ease(y - y0)];
  const top = grain(x0, y0) * (1 - tx) + grain(x0 + 1, y0) * tx;
  const bottom = grain(x0, y0 + 1) * (1 - tx) + grain(x0 + 1, y0 + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

export const shade = ([r, g, b]: Rgb, amount: number): Rgb => [r * amount, g * amount, b * amount];
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const steel =
  (tone: Rgb = [168, 172, 176]): Paint =>
  (u, v) => {
    const scratches = noise(u * 9, v * 90) * 0.16;
    const stains = noise(u * 7 + 3, v * 9) * 0.3;
    return shade(tone, 0.72 + scratches + stains);
  };

export const brass: Paint = (u, v) => shade([196, 150, 68], 0.7 + noise(u * 12, v * 12) * 0.45);

/** Tiras de cuero enrolladas en diagonal. */
export const wrap =
  (tone: Rgb, turns: number): Paint =>
  (u, v) => {
    const strip = (v * turns + u) % 1;
    const edge = Math.min(strip, 1 - strip) < 0.1 ? 0.5 : 1;
    return shade(tone, edge * (0.75 + 0.35 * Math.sin(strip * Math.PI) + noise(u * 20, v * 40) * 0.15));
  };

export const wood: Paint = (u, v) => {
  const rings = Math.sin((u * 6 + noise(u * 5, v * 3) * 1.6) * 9);
  return shade([136, 92, 52], 0.78 + rings * 0.1 + noise(u * 40, v * 6) * 0.25);
};

/** Tela tejida con un ribete claro en los dos bordes. */
export const cloth =
  (tone: Rgb, trim: Rgb): Paint =>
  (u, v) => {
    const weave = 0.88 + 0.12 * Math.sin(u * 260) * Math.sin(v * 160);
    const folds = 0.84 + 0.2 * noise(u * 14, v * 2.5);
    return shade(v < 0.07 || v > 0.93 ? trim : tone, weave * folds);
  };

/** Escamas en filas alternas. */
export const scales =
  (tone: Rgb, across: number, down: number): Paint =>
  (u, v) => {
    const row = Math.floor(v * down);
    const x = (u * across + (row % 2) / 2) % 1;
    const y = (v * down) % 1;
    const edge = Math.hypot(x - 0.5, y * 0.9);
    return shade(tone, edge > 0.62 ? 0.42 : 0.68 + y * 0.42 + noise(u * 50, v * 50) * 0.12);
  };

/** Pinta cada zona de la textura con su material. */
export function paintTexture(width: number, height: number, zones: [Zone, Paint][]): Picture {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const [[left, top, right, bottom], paint] of zones) {
    // Un píxel de más por cada lado, para que en los bordes no asome la zona vecina.
    for (let y = Math.max(0, Math.floor(top * height) - 1); y < Math.min(height, Math.ceil(bottom * height) + 1); y++) {
      for (let x = Math.max(0, Math.floor(left * width) - 1); x < Math.min(width, Math.ceil(right * width) + 1); x++) {
        const u = Math.min(1, Math.max(0, ((x + 0.5) / width - left) / (right - left)));
        const v = Math.min(1, Math.max(0, ((y + 0.5) / height - top) / (bottom - top)));
        data.set(paint(u, v).map(Math.round), (y * width + x) * 4);
      }
    }
  }
  return { width, height, data };
}
