// Compresión de texturas por bloques (BCn / DXT). Cada bloque de 4×4 píxeles ocupa 8 o 16 bytes:
//   BC1: 8 bytes de color (dos colores base y, por píxel, cuál de las 4 mezclas usa).
//   BC3: 8 bytes de transparencia + 8 de color como BC1.
//   BC4: 8 bytes con un solo canal.
import { viewOf } from './bytes.ts';

export type BlockKind = 'bc1' | 'bc3' | 'bc4';

export const blockBytes = (kind: BlockKind): number => (kind === 'bc3' ? 16 : 8);
export const blocksAcross = (pixels: number): number => Math.max(1, Math.ceil(pixels / 4));

/** Paleta de trabajo: 4 colores RGB seguidos. */
const palette = new Float64Array(12);

function expand565(color: number, at: number): void {
  const r = (color >> 11) & 31;
  const g = (color >> 5) & 63;
  const b = color & 31;
  palette[at] = (r << 3) | (r >> 2);
  palette[at + 1] = (g << 2) | (g >> 4);
  palette[at + 2] = (b << 3) | (b >> 2);
}

/** Rellena la paleta de un bloque. Devuelve `true` si es la variante de 3 colores + transparente (solo BC1). */
function buildPalette(c0: number, c1: number, kind: BlockKind): boolean {
  expand565(c0, 0);
  expand565(c1, 3);
  const threeColors = kind === 'bc1' && c0 <= c1;
  for (let i = 0; i < 3; i++) {
    const a = palette[i];
    const b = palette[3 + i];
    palette[6 + i] = threeColors ? (a + b) >> 1 : Math.floor((2 * a + b) / 3);
    palette[9 + i] = threeColors ? 0 : Math.floor((a + 2 * b) / 3);
  }
  return threeColors;
}

const ramp = new Uint8Array(8);

/** Los 8 niveles de un bloque de un canal (BC4, o la transparencia de BC3). */
function buildRamp(a0: number, a1: number): void {
  ramp[0] = a0;
  ramp[1] = a1;
  const steps = a0 > a1 ? 7 : 5;
  for (let i = 1; i < steps; i++) ramp[i + 1] = Math.floor(((steps - i) * a0 + i * a1) / steps);
  if (steps === 5) {
    ramp[6] = 0;
    ramp[7] = 255;
  }
}

/** Descomprime bloques puestos por filas. En BC4 el canal sale repetido en R, G, B y A. */
export function decodeBlocks(
  kind: BlockKind,
  blocks: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  const view = viewOf(blocks);
  const size = blockBytes(kind);
  const wide = blocksAcross(width);
  const tall = blocksAcross(height);

  for (let by = 0; by < tall; by++) {
    for (let bx = 0; bx < wide; bx++) {
      const at = (by * wide + bx) * size;
      let bits = 0;
      let threeColors = false;
      let low = 0;
      let high = 0;
      if (kind !== 'bc4') {
        const color = at + size - 8;
        threeColors = buildPalette(view.getUint16(color, true), view.getUint16(color + 2, true), kind);
        bits = view.getUint32(color + 4, true);
      }
      if (kind !== 'bc1') {
        buildRamp(blocks[at], blocks[at + 1]);
        // 16 índices de 3 bits: se parten en dos mitades de 24 para no salir de los 32 bits de JavaScript.
        low = blocks[at + 2] | (blocks[at + 3] << 8) | (blocks[at + 4] << 16);
        high = blocks[at + 5] | (blocks[at + 6] << 8) | (blocks[at + 7] << 16);
      }
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3);
        const y = by * 4 + (i >> 2);
        if (x >= width || y >= height) continue;
        const to = (y * width + x) * 4;
        const level = kind === 'bc1' ? 255 : ramp[((i < 8 ? low : high) >> (3 * (i & 7))) & 7];
        if (kind === 'bc4') {
          out[to] = out[to + 1] = out[to + 2] = out[to + 3] = level;
          continue;
        }
        const pick = (bits >>> (2 * i)) & 3;
        out[to] = palette[pick * 3];
        out[to + 1] = palette[pick * 3 + 1];
        out[to + 2] = palette[pick * 3 + 2];
        out[to + 3] = threeColors && pick === 3 ? 0 : level;
      }
    }
  }
  return out;
}

// --- Compresión del color ---------------------------------------------------------------------------------------

/** Los 16 píxeles del bloque que se está comprimiendo (RGB) y cuáles son transparentes (bits). */
const pixels = new Float64Array(48);
const ends = new Float64Array(6);
let clear = 0;

const to5 = (v: number): number => Math.max(0, Math.min(31, Math.round((v * 31) / 255)));
const to6 = (v: number): number => Math.max(0, Math.min(63, Math.round((v * 63) / 255)));
const pack565 = (at: number): number => (to5(ends[at]) << 11) | (to6(ends[at + 1]) << 5) | to5(ends[at + 2]);

/** Primeros extremos: la recta que mejor atraviesa los colores del bloque, y sus dos puntas. */
function guessEnds(): boolean {
  let count = 0;
  const mean = [0, 0, 0];
  for (let i = 0; i < 16; i++) {
    if (clear & (1 << i)) continue;
    count++;
    for (let c = 0; c < 3; c++) mean[c] += pixels[i * 3 + c];
  }
  if (!count) return false;
  for (let c = 0; c < 3; c++) mean[c] /= count;

  let axis = [1, 1, 1];
  for (let round = 0; round < 6; round++) {
    const next = [0, 0, 0];
    for (let i = 0; i < 16; i++) {
      if (clear & (1 << i)) continue;
      let along = 0;
      for (let c = 0; c < 3; c++) along += (pixels[i * 3 + c] - mean[c]) * axis[c];
      for (let c = 0; c < 3; c++) next[c] += (pixels[i * 3 + c] - mean[c]) * along;
    }
    const length = Math.hypot(next[0], next[1], next[2]);
    if (length < 1e-6) break;
    axis = next.map((v) => v / length);
  }

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < 16; i++) {
    if (clear & (1 << i)) continue;
    let along = 0;
    for (let c = 0; c < 3; c++) along += (pixels[i * 3 + c] - mean[c]) * axis[c];
    min = Math.min(min, along);
    max = Math.max(max, along);
  }
  for (let c = 0; c < 3; c++) {
    ends[c] = mean[c] + axis[c] * max;
    ends[3 + c] = mean[c] + axis[c] * min;
  }
  return true;
}

interface Fit {
  c0: number;
  c1: number;
  bits: number;
  error: number;
}

/** Redondea los extremos a 16 bits y elige para cada píxel el color más parecido. */
function fitIndices(kind: BlockKind): Fit {
  let c0 = pack565(0);
  let c1 = pack565(3);
  // En BC1 el orden de los dos colores decide la variante: mayor primero son 4 colores; si no, 3 + transparente.
  if (kind === 'bc1' && (clear ? c0 > c1 : c0 < c1)) [c0, c1] = [c1, c0];
  const choices = buildPalette(c0, c1, kind) ? 3 : 4;
  let bits = 0;
  let error = 0;
  for (let i = 0; i < 16; i++) {
    let best = 3;
    if (!(clear & (1 << i))) {
      let least = Infinity;
      for (let p = 0; p < choices; p++) {
        const r = pixels[i * 3] - palette[p * 3];
        const g = pixels[i * 3 + 1] - palette[p * 3 + 1];
        const b = pixels[i * 3 + 2] - palette[p * 3 + 2];
        const distance = r * r + g * g + b * b;
        if (distance < least) {
          least = distance;
          best = p;
        }
      }
      error += least;
    }
    bits |= best << (2 * i);
  }
  return { c0, c1, bits: bits >>> 0, error };
}

/** Con los índices ya elegidos, recalcula los extremos que dan menos error (mínimos cuadrados). */
function refineEnds(fit: Fit, threeColors: boolean): boolean {
  const weights = threeColors ? [1, 0, 0.5, 0] : [1, 0, 2 / 3, 1 / 3];
  let aa = 0;
  let ab = 0;
  let bb = 0;
  const ax = [0, 0, 0];
  const bx = [0, 0, 0];
  for (let i = 0; i < 16; i++) {
    if (clear & (1 << i)) continue;
    const a = weights[(fit.bits >>> (2 * i)) & 3];
    const b = 1 - a;
    aa += a * a;
    ab += a * b;
    bb += b * b;
    for (let c = 0; c < 3; c++) {
      ax[c] += a * pixels[i * 3 + c];
      bx[c] += b * pixels[i * 3 + c];
    }
  }
  const det = aa * bb - ab * ab;
  if (Math.abs(det) < 1e-6) return false;
  for (let c = 0; c < 3; c++) {
    ends[c] = (ax[c] * bb - bx[c] * ab) / det;
    ends[3 + c] = (bx[c] * aa - ax[c] * ab) / det;
  }
  return true;
}

function fitBlock(kind: BlockKind): Fit {
  if (!guessEnds()) return { c0: 0, c1: 0, bits: 0xffffffff, error: 0 };
  let best = fitIndices(kind);
  for (let round = 0; round < 2 && best.error > 0; round++) {
    if (!refineEnds(best, kind === 'bc1' && best.c0 <= best.c1)) break;
    const next = fitIndices(kind);
    if (next.error >= best.error) break;
    best = next;
  }
  return best;
}

/**
 * Comprime el color de una imagen escribiendo encima de `blocks`. La mitad de transparencia de BC3 no se toca: en
 * MHGU suele guardar el brillo del metal o el recorte de la pieza, y una skin solo cambia el color.
 */
export function encodeColor(
  kind: 'bc1' | 'bc3',
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blocks: Uint8Array,
): void {
  const view = viewOf(blocks);
  const size = blockBytes(kind);
  const wide = blocksAcross(width);
  const tall = blocksAcross(height);
  for (let by = 0; by < tall; by++) {
    for (let bx = 0; bx < wide; bx++) {
      clear = 0;
      for (let i = 0; i < 16; i++) {
        const x = Math.min(width - 1, bx * 4 + (i & 3));
        const y = Math.min(height - 1, by * 4 + (i >> 2));
        const from = (y * width + x) * 4;
        pixels[i * 3] = data[from];
        pixels[i * 3 + 1] = data[from + 1];
        pixels[i * 3 + 2] = data[from + 2];
        if (kind === 'bc1' && data[from + 3] < 128) clear |= 1 << i;
      }
      const fit = fitBlock(kind);
      const at = (by * wide + bx) * size + size - 8;
      view.setUint16(at, fit.c0, true);
      view.setUint16(at + 2, fit.c1, true);
      view.setUint32(at + 4, fit.bits, true);
    }
  }
}
