// La paleta de una pieza: los pocos colores de los que está hecha. Se saca mirando la superficie del modelo (no la
// textura entera, que suele tener zonas que no se ven) y agrupando los colores parecidos.
import type { ItemMesh } from '../game/item.ts';
import { toHex, writeLab, type Lab } from './lab.ts';

export interface Tone {
  /** Color medio del grupo: decide qué píxeles son de este tono. */
  center: Lab;
  /** El color que se ve a simple vista: el de las zonas iluminadas, sin contar las sombras pintadas. */
  color: Lab;
  hex: string;
  /** Qué parte de la superficie ocupa, de 0 a 1. */
  share: number;
}

const SAMPLES = 12_000;
const MAX_TONES = 5;
/** Dos grupos más parecidos que esto se juntan. */
const SAME_TONE = 0.09;
/** Un color con menos superficie que esto no merece una muestra propia. */
const MIN_SHARE = 0.015;
const ROUNDS = 12;

/** Baja la importancia del color en las zonas oscuras, donde el ojo apenas lo distingue. */
export const DARK = 0.15;
/** Cuánto cuenta la claridad frente al color al decidir si dos colores son «el mismo». */
const LIGHT_WEIGHT = 0.3;

/**
 * Un material pintado con luces y sombras cambia mucho de claridad, pero apenas en la proporción entre color y
 * claridad. Comparando esa proporción, el rojo oscuro de un pliegue y el rojo vivo del borde caen en el mismo grupo.
 */
export function toneDistance(L: number, a: number, b: number, tone: Lab): number {
  const [tL, ta, tb] = tone;
  const da = a / (L + DARK) - ta / (tL + DARK);
  const db = b / (L + DARK) - tb / (tL + DARK);
  const dL = (L - tL) * LIGHT_WEIGHT;
  return Math.sqrt(da * da + db * db + dL * dL);
}

/** Números «al azar» que salen siempre iguales: la misma pieza da siempre la misma paleta. */
function sequence(): () => number {
  let state = 0x2545f491;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Colores de puntos repartidos por la superficie del modelo, tres números (L, a, b) por punto. */
function sampleSurface(meshes: ItemMesh[]): Float32Array {
  const triangles: { mesh: ItemMesh; at: number; until: number }[] = [];
  let area = 0;
  for (const mesh of meshes) {
    const { positions: p, triangles: t } = mesh;
    for (let at = 0; at < t.length; at += 3) {
      const [a, b, c] = [t[at] * 3, t[at + 1] * 3, t[at + 2] * 3];
      const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
      const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
      triangles.push({ mesh, at, until: area });
    }
  }

  const random = sequence();
  const out: number[] = [];
  const lab = new Float32Array(3);
  let current = 0;
  for (let i = 0; i < SAMPLES && area > 0; i++) {
    const target = ((i + 0.5) / SAMPLES) * area;
    while (triangles[current].until < target) current++;
    const { mesh, at } = triangles[current];
    // Punto cualquiera del triángulo.
    let [s, r] = [random(), random()];
    if (s + r > 1) [s, r] = [1 - s, 1 - r];
    const uv = [0, 1].map((axis) => {
      const [a, b, c] = [0, 1, 2].map((corner) => mesh.uvs[mesh.triangles[at + corner] * 2 + axis]);
      const value = a + (b - a) * s + (c - a) * r;
      return value - Math.floor(value);
    });
    const { width, height, data } = mesh.texture.picture;
    const pixel = (Math.floor(uv[1] * height) * width + Math.floor(uv[0] * width)) * 4;
    if (mesh.blend === 'cutout' && data[pixel + 3] / 255 < mesh.cutoff) continue;
    writeLab(data[pixel], data[pixel + 1], data[pixel + 2], lab, 0);
    out.push(...lab);
  }
  return Float32Array.from(out);
}

function nearest(samples: Float32Array, at: number, tones: Lab[]): { index: number; distance: number } {
  let index = 0;
  let distance = Infinity;
  tones.forEach((tone, i) => {
    const d = toneDistance(samples[at], samples[at + 1], samples[at + 2], tone);
    if (d < distance) [index, distance] = [i, d];
  });
  return { index, distance };
}

/** Grupos de colores parecidos (k-medias). Empieza por colores lo más distintos posible entre sí. */
function group(samples: Float32Array): { lab: Lab; count: number }[] {
  const labAt = (at: number): Lab => [samples[at], samples[at + 1], samples[at + 2]];
  let tones: Lab[] = [labAt(0)];
  let counts: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const sums = tones.map(() => [0, 0, 0]);
    counts = tones.map(() => 0);
    let farthest = { at: 0, score: 0 };
    for (let at = 0; at < samples.length; at += 3) {
      const { index, distance } = nearest(samples, at, tones);
      for (let c = 0; c < 3; c++) sums[index][c] += samples[at + c];
      counts[index]++;
      // En lo casi negro el color es ruido de compresión: no sirve para abrir un grupo nuevo.
      const score = distance * Math.min(1, samples[at] / 0.3);
      if (score > farthest.score) farthest = { at, score };
    }
    tones = tones.map((tone, i): Lab => (counts[i] ? [sums[i][0] / counts[i], sums[i][1] / counts[i], sums[i][2] / counts[i]] : tone));
    if (tones.length < MAX_TONES && round < ROUNDS - 4 && farthest.score > SAME_TONE) {
      tones.push(labAt(farthest.at));
      counts.push(0);
    }
  }
  return tones.map((lab, i) => ({ lab, count: counts[i] }));
}

/** Junta los dos grupos más parecidos mientras sean casi iguales o alguno sea demasiado pequeño. */
function simplify(groups: { lab: Lab; count: number }[], total: number): { lab: Lab; count: number }[] {
  const list = groups.filter(({ count }) => count > 0);
  while (list.length > 1) {
    let best = { i: 0, j: 1, distance: Infinity };
    list.forEach((a, i) => {
      list.slice(i + 1).forEach((b, k) => {
        const small = Math.min(a.count, b.count) < total * MIN_SHARE;
        const distance = toneDistance(...a.lab, b.lab) - (small ? 10 : 0);
        if (distance < best.distance) best = { i, j: i + 1 + k, distance };
      });
    });
    if (best.distance >= SAME_TONE) break;
    const [a, b] = [list[best.i], list[best.j]];
    const count = a.count + b.count;
    const mean = (c: 0 | 1 | 2) => (a.lab[c] * a.count + b.lab[c] * b.count) / count;
    list[best.i] = { lab: [mean(0), mean(1), mean(2)], count };
    list.splice(best.j, 1);
  }
  return list;
}

/** Media del tercio más claro de cada grupo. */
function visibleColors(samples: Float32Array, centers: Lab[]): Lab[] {
  const members = centers.map((): Lab[] => []);
  for (let at = 0; at < samples.length; at += 3) {
    members[nearest(samples, at, centers).index].push([samples[at], samples[at + 1], samples[at + 2]]);
  }
  return members.map((list, i): Lab => {
    if (!list.length) return centers[i];
    const lightest = list.sort((a, b) => b[0] - a[0]).slice(0, Math.ceil(list.length / 3));
    const mean = (c: 0 | 1 | 2) => lightest.reduce((sum, lab) => sum + lab[c], 0) / lightest.length;
    return [mean(0), mean(1), mean(2)];
  });
}

/** Los colores de una pieza, del que más superficie ocupa al que menos. */
export function findPalette(meshes: ItemMesh[]): Tone[] {
  const samples = sampleSurface(meshes.filter((mesh) => mesh.texture.editable));
  if (!samples.length) return [];
  const total = samples.length / 3;
  const groups = simplify(group(samples), total).sort((a, b) => b.count - a.count);
  const colors = visibleColors(samples, groups.map(({ lab }) => lab));
  return groups.map(({ lab, count }, i) => ({ center: lab, color: colors[i], hex: toHex(colors[i]), share: count / total }));
}

/** A qué tono de la paleta pertenece un color (de 0 a 255 por canal). `null` si no hay paleta. */
export function nearestTone(palette: Tone[], r: number, g: number, b: number): number | null {
  if (!palette.length) return null;
  const lab = new Float32Array(3);
  writeLab(r, g, b, lab, 0);
  return nearest(lab, 0, palette.map((tone) => tone.center)).index;
}
