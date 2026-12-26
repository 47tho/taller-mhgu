// Cambia los colores de una imagen: cada color de la paleta por otro, y ajustes para todos a la vez.
import type { Picture } from '../formats/bytes.ts';
import { writeLab, writeRgb, type Lab } from './lab.ts';
import { DARK, toneDistance, type Tone } from './palette.ts';

export interface ColorChange {
  /**
   * Color nuevo de cada tono de la paleta, por su posición, antes de los ajustes generales. Los que no están se quedan
   * como en el juego.
   */
  tones: Readonly<Record<number, Lab>>;
  /** Giro de todos los colores, de -180 a 180 grados. */
  hue: number;
  /** De -100 (gris) a 100 (el doble de color). */
  saturation: number;
  /** De -100 (negro) a 100 (el doble de claro). */
  light: number;
  /** De -100 (plano) a 100. */
  contrast: number;
}

export const NO_CHANGE: ColorChange = { tones: {}, hue: 0, saturation: 0, light: 0, contrast: 0 };

const isGlobalNeutral = (change: ColorChange): boolean =>
  !change.hue && !change.saturation && !change.light && !change.contrast;

export const isNeutral = (change: ColorChange): boolean => isGlobalNeutral(change) && !Object.keys(change.tones).length;

/** Lo suave que es el paso de un tono a otro. Más bajo: bordes más marcados. */
const SOFTNESS = 0.035;
/** Un píxel que pertenece menos que esto a los tonos cambiados se copia tal cual. */
const UNTOUCHED = 0.02;

/** Pasos de la tabla de claridad: de sobra para los 256 niveles de una imagen. */
const LIGHT_STEPS = 4096;

type Transform = (L: number, a: number, b: number, out: Float32Array | Float64Array) => void;

/** Lleva un tono a otro color conservando las luces, las sombras y las vetas que tenía. */
function toneTransform(from: Lab, to: Lab): Transform {
  const shiftA = to[1] / (to[0] + DARK) - from[1] / (from[0] + DARK);
  const shiftB = to[2] / (to[0] + DARK) - from[2] / (from[0] + DARK);
  // La claridad se reparte entre multiplicar (guarda el contraste) y una curva (no quema los brillos).
  const gain = to[0] / Math.max(from[0], 0.02);
  const curve = Math.log(clamp(to[0], 0.02, 0.98)) / Math.log(clamp(from[0], 0.02, 0.98));
  // En una tabla, porque una potencia por píxel frenaría los controles.
  const lights = Float32Array.from({ length: LIGHT_STEPS + 1 }, (_, i) => {
    const L = i / LIGHT_STEPS;
    return 0.5 * Math.min(1.1, L * gain) + 0.5 * L ** curve;
  });
  return (L, a, b, out) => {
    const light = lights[(clamp(L, 0, 1) * LIGHT_STEPS + 0.5) | 0];
    out[0] = light;
    out[1] = (a / (L + DARK) + shiftA) * (light + DARK);
    out[2] = (b / (L + DARK) + shiftB) * (light + DARK);
  };
}

function globalTransform(change: ColorChange, middle: number): Transform {
  const angle = (change.hue * Math.PI) / 180;
  const chroma = 1 + change.saturation / 100;
  const cos = Math.cos(angle) * chroma;
  const sin = Math.sin(angle) * chroma;
  const gain = 1 + change.light / 100;
  const contrast = 1 + change.contrast / 100;
  return (L, a, b, out) => {
    out[0] = Math.max(0, (middle + (L - middle) * contrast) * gain);
    out[1] = a * cos - b * sin;
    out[2] = a * sin + b * cos;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Cómo queda un tono de la paleta con los cambios puestos. */
export function changedTone(tone: Tone, index: number, change: ColorChange): Lab {
  const lab = change.tones[index] ?? tone.color;
  const out = new Float64Array(3);
  globalTransform(change, lab[0])(...lab, out);
  return [out[0], out[1], out[2]];
}

/**
 * Lo contrario: qué color hay que dar a un tono para que, después de los ajustes generales, se vea justo `wanted`. Sin
 * esto, elegir un verde con el tono girado daría un morado.
 */
export function toneFor([L, a, b]: Lab, change: ColorChange): Lab {
  const angle = (-change.hue * Math.PI) / 180;
  // Con la saturación o la claridad al mínimo no hay vuelta atrás: se evita dividir entre cero.
  const chroma = Math.max(0.02, 1 + change.saturation / 100);
  const gain = Math.max(0.02, 1 + change.light / 100);
  return [
    L / gain,
    (a * Math.cos(angle) - b * Math.sin(angle)) / chroma,
    (a * Math.sin(angle) + b * Math.cos(angle)) / chroma,
  ];
}

/** Aplica cambios a una imagen. Guarda lo que cuesta calcular, para que mover un control sea fluido. */
export class Recolorer {
  private readonly source: Picture;
  private readonly palette: Tone[];
  private readonly lab: Float32Array;
  /** Claridad media: el contraste separa los tonos a partir de ella. */
  private readonly middle: number;
  /** Cuánto pertenece cada píxel a cada tono, de 0 a 1. */
  private weights: Float32Array | null = null;

  constructor(source: Picture, palette: Tone[]) {
    this.source = source;
    this.palette = palette;
    const count = source.width * source.height;
    this.lab = new Float32Array(count * 3);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      writeLab(source.data[i * 4], source.data[i * 4 + 1], source.data[i * 4 + 2], this.lab, i * 3);
      sum += this.lab[i * 3];
    }
    this.middle = sum / count;
  }

  private getWeights(): Float32Array {
    if (this.weights) return this.weights;
    const { lab, palette } = this;
    const count = lab.length / 3;
    const weights = new Float32Array(count * palette.length);
    const scores = new Float32Array(palette.length);
    for (let i = 0; i < count; i++) {
      let closest = Infinity;
      palette.forEach((tone, t) => {
        scores[t] = toneDistance(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2], tone.center);
        closest = Math.min(closest, scores[t]);
      });
      let total = 0;
      for (let t = 0; t < scores.length; t++) total += scores[t] = Math.exp((closest - scores[t]) / SOFTNESS);
      for (let t = 0; t < scores.length; t++) weights[i * palette.length + t] = scores[t] / total;
    }
    return (this.weights = weights);
  }

  /** Apaga todo lo que no es de un tono. `picture` es la textura ya cambiada, para verla con sus colores nuevos. */
  spotlight(picture: Picture, tone: number): Picture {
    const weights = this.getWeights();
    const out = picture.data.slice();
    for (let i = 0, p = 0; p < out.length; i++, p += 4) {
      const weight = weights[i * this.palette.length + tone];
      const gray = (out[p] * 0.3 + out[p + 1] * 0.59 + out[p + 2] * 0.11) * 0.35;
      for (let c = p; c < p + 3; c++) out[c] = gray + (out[c] - gray) * weight;
    }
    return { ...picture, data: out };
  }

  /** Devuelve una imagen nueva con los colores cambiados y la misma transparencia. */
  apply(change: ColorChange): Picture {
    const { width, height, data } = this.source;
    const out = data.slice();
    const tones = Object.entries(change.tones)
      .map(([index, color]) => ({ index: Number(index), color }))
      .filter(({ index }) => this.palette[index])
      .map(({ index, color }) => ({ index, transform: toneTransform(this.palette[index].color, color) }));
    const everything = isGlobalNeutral(change) ? null : globalTransform(change, this.middle);
    if (!tones.length && !everything) return { width, height, data: out };

    const weights = tones.length ? this.getWeights() : null;
    const color = new Float32Array(3);
    const moved = new Float32Array(3);
    for (let i = 0, p = 0; p < data.length; i++, p += 4) {
      let L = this.lab[i * 3];
      let a = this.lab[i * 3 + 1];
      let b = this.lab[i * 3 + 2];
      let touched = 0;
      if (weights) {
        const L0 = L;
        const a0 = a;
        const b0 = b;
        for (const { index, transform } of tones) {
          const weight = weights[i * this.palette.length + index];
          if (weight < 0.004) continue;
          transform(L0, a0, b0, moved);
          L += (moved[0] - L0) * weight;
          a += (moved[1] - a0) * weight;
          b += (moved[2] - b0) * weight;
          touched += weight;
        }
      }
      if (everything) {
        everything(L, a, b, color);
        writeRgb(color[0], color[1], color[2], out, p);
      } else if (touched >= UNTOUCHED) {
        writeRgb(L, a, b, out, p);
      }
    }
    return { width, height, data: out };
  }
}
