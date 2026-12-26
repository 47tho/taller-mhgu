// Qué hay en cada byte de un vértice, según el formato de su malla. Sale de la tabla de formatos del propio juego
// (`AppShaderPackage.mfx`) y está comprobado en todas las armas y armaduras. La posición está siempre al principio.
import { floatToHalf, halfToFloat } from './bytes.ts';

type Kind = 'half' | 'snorm16' | 'unorm8' | 'u16' | 'u8';

interface Field {
  kind: Kind;
  at: number;
}

const SIZE: Record<Kind, number> = { half: 2, snorm16: 2, unorm8: 1, u16: 2, u8: 1 };

const fields = (kind: Kind, at: number, count = 1): Field[] =>
  Array.from({ length: count }, (_, i) => ({ kind, at: at + SIZE[kind] * i }));

export interface VertexLayout {
  /** Los huesos que mueven el vértice: 1, 2, 4 u 8. */
  joints: Field[];
  /** Cuánto manda cada hueso. Si falta el último, es lo que queda hasta 1. */
  weights: Field[];
  /** Coordenadas de textura. La primera es la que se ve; las demás la repiten o están a cero. */
  uvs: number[];
  /** Opacidad, solo en destellos y estelas. */
  alpha?: number;
  /** Las costuras (ver `seams.ts`) guardan la normal en tres enteros de 10 bits. Las demás mallas, en tres bytes. */
  packedNormal?: number;
}

/** Byte del vértice en el que empieza la normal, menos en las costuras. */
export const NORMAL = 8;

const RIGID = { joints: fields('u16', 6), weights: [] };
const PAIR = fields('snorm16', 6);
const FOUR = { joints: fields('u8', 16, 4), weights: [...PAIR, ...fields('half', 24, 2)] };
const EIGHT = {
  joints: fields('u8', 16, 8),
  weights: [...PAIR, ...fields('unorm8', 12, 4), ...fields('half', 28, 2)],
};

export const LAYOUTS: Record<number, VertexLayout> = {
  0xa8fab018: { ...RIGID, uvs: [16] },
  0xcbf6c01a: { ...RIGID, uvs: [16], alpha: 23 },
  0xd877801b: { ...RIGID, uvs: [16, 20, 24, 28] },
  0x707fb01c: { ...RIGID, uvs: [16, 20, 24, 28], alpha: 35 },
  0xc31f201d: { joints: fields('half', 20, 2), weights: PAIR, uvs: [16] },
  0xa013501f: { joints: fields('half', 20, 2), weights: PAIR, uvs: [16], alpha: 27 },
  0xb3921020: { joints: fields('half', 16, 2), weights: PAIR, uvs: [20, 24, 28, 32] },
  0x1b9a2021: { joints: fields('half', 16, 2), weights: PAIR, uvs: [20, 24, 28, 32], alpha: 39 },
  0x14d40022: { ...FOUR, uvs: [20] },
  0x64593025: { ...FOUR, uvs: [20, 28, 32, 36] },
  0xbb424027: { ...EIGHT, uvs: [24] },
  0xcbcf702a: { ...EIGHT, uvs: [24, 36, 40, 44] },
  // Costuras.
  0xb0983013: { ...RIGID, uvs: [], packedNormal: 8 },
  0xdb7da014: { joints: fields('u16', 12, 2), weights: PAIR, uvs: [], packedNormal: 8 },
  0x0cb68015: { joints: fields('u8', 8, 4), weights: fields('unorm8', 12, 4), uvs: [], packedNormal: 16 },
  0xa320c016: { joints: fields('u8', 8, 8), weights: fields('unorm8', 16, 8), uvs: [], packedNormal: 24 },
};

/** Qué huesos mueven cada vértice y cuánto. */
export interface Skin {
  /** Cuántos huesos hay apuntados por vértice. Los que sobran tienen peso 0. */
  influences: number;
  joints: Uint8Array;
  weights: Float32Array;
}

/** Por debajo de esto, el juego no cuenta el hueso. */
export const MIN_WEIGHT = 0.0005;

function read(view: DataView, at: number, kind: Kind): number {
  switch (kind) {
    case 'half':
      return halfToFloat(view.getUint16(at, true));
    case 'snorm16':
      return view.getInt16(at, true) / 32767;
    case 'unorm8':
      return view.getUint8(at) / 255;
    case 'u16':
      return view.getUint16(at, true);
    case 'u8':
      return view.getUint8(at);
  }
}

function write(view: DataView, at: number, kind: Kind, value: number): void {
  switch (kind) {
    case 'half':
      return view.setUint16(at, floatToHalf(value), true);
    case 'snorm16':
      return view.setInt16(at, Math.round(value * 32767), true);
    case 'unorm8':
      return view.setUint8(at, Math.round(value * 255));
    case 'u16':
      return view.setUint16(at, value, true);
    case 'u8':
      return view.setUint8(at, value);
  }
}

export function readSkin(view: DataView, at: number, stride: number, count: number, { joints, weights }: VertexLayout): Skin {
  const influences = joints.length;
  const skin: Skin = { influences, joints: new Uint8Array(count * influences), weights: new Float32Array(count * influences) };
  for (let v = 0; v < count; v++) {
    let rest = 1;
    joints.forEach((joint, i) => {
      const field = weights[i];
      const weight = field ? read(view, at + stride * v + field.at, field.kind) : rest;
      rest -= weight;
      if (weight < MIN_WEIGHT) return;
      skin.joints[v * influences + i] = read(view, at + stride * v + joint.at, joint.kind);
      skin.weights[v * influences + i] = weight;
    });
  }
  return skin;
}

/** Los huesos de un vértice, del que más manda al que menos. Si no caben todos, se quedan los más fuertes. */
export function strongest({ influences, joints, weights }: Skin, v: number, room: number): { joint: number; weight: number }[] {
  const all = Array.from({ length: influences }, (_, i) => ({ joint: joints[v * influences + i], weight: weights[v * influences + i] }))
    .filter(({ weight }) => weight >= MIN_WEIGHT)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, room);
  const total = all.reduce((sum, { weight }) => sum + weight, 0);
  return all.map(({ joint, weight }) => ({ joint, weight: weight / total }));
}

/** Escribe los huesos de un vértice que empieza en `at`. Devuelve cuántos han hecho falta. */
export function writeSkin(view: DataView, at: number, { joints, weights }: VertexLayout, skin: Skin, v: number): number {
  const bones = strongest(skin, v, joints.length);
  joints.forEach((field, i) => write(view, at + field.at, field.kind, bones[i]?.joint ?? 0));
  weights.forEach((field, i) => write(view, at + field.at, field.kind, bones[i]?.weight ?? 0));
  return bones.length;
}

export const readUv = (view: DataView, at: number): number[] => [read(view, at, 'half'), read(view, at + 2, 'half')];

export function writeUv(view: DataView, at: number, u: number, v: number): void {
  write(view, at, 'half', u);
  write(view, at + 2, 'half', v);
}

export function readNormal(view: DataView, at: number, { packedNormal }: VertexLayout): number[] {
  if (packedNormal === undefined) return [0, 1, 2].map((axis) => view.getInt8(at + NORMAL + axis) / 127);
  const packed = view.getUint32(at + packedNormal, true);
  return [0, 10, 20].map((shift) => (((packed >>> shift) & 1023) / 1023) * 2 - 1);
}

export function writeNormal(view: DataView, at: number, { packedNormal }: VertexLayout, x: number, y: number, z: number): void {
  if (packedNormal === undefined) {
    [x, y, z].forEach((value, axis) => view.setInt8(at + NORMAL + axis, Math.round(value * 127)));
    return;
  }
  const [a, b, c] = [x, y, z].map((value) => Math.round((value * 0.5 + 0.5) * 1023));
  view.setUint32(at + packedNormal, ((3 << 30) | (c << 20) | (b << 10) | a) >>> 0, true);
}
