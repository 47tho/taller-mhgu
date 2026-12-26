// Saber si una pieza ha cambiado en Blender. Aunque nadie la toque, vuelve con los vértices en otro orden y con pequeños
// redondeos, así que se comparan las caras una a una.
import { nearestIn, weld } from '../formats/geometry.ts';
import type { MeshData } from '../formats/model.ts';
import type { Skin } from '../formats/vertex.ts';
import { faceNormal } from './faces.ts';

/** Diferencias que son solo redondeos. */
const SAME_NORMAL = 0.04;
const SAME_UV = 0.001;
const SAME_WEIGHT = 0.02;

interface Face {
  key: string;
  corners: number[];
}

/** Las caras de una malla, empezando siempre por el mismo punto. Las aplastadas no cuentan: no se ven. */
function facesOf({ positions, triangles }: MeshData, place: (v: number) => number): Face[] {
  const faces: Face[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [...triangles.subarray(t, t + 3)];
    if (!faceNormal(positions, corners)) continue;
    const points = corners.map(place);
    const first = points.indexOf(Math.min(...points));
    const turn = [first, (first + 1) % 3, (first + 2) % 3];
    faces.push({ key: turn.map((i) => points[i]).join(), corners: turn.map((i) => corners[i]) });
  }
  return faces;
}

const isNear = (a: Float32Array, b: Float32Array, i: number, j: number, size: number, slack: number): boolean =>
  Array.from({ length: size }).every((_, n) => Math.abs(a[i * size + n] - b[j * size + n]) <= slack);

/** Blender las guarda todas con largo 1. El juego tiene algunas más cortas, y alguna a cero que Blender se inventa. */
function hasSameNormal(a: Float32Array, b: Float32Array, i: number, j: number): boolean {
  const normal = a.subarray(i * 3, i * 3 + 3);
  const length = Math.hypot(...normal);
  return length < 0.05 || normal.every((value, axis) => Math.abs(value / length - b[j * 3 + axis]) <= SAME_NORMAL);
}

function hasSameWeights(a: Skin, b: Skin, i: number, j: number): boolean {
  const difference = new Map<number, number>();
  const add = ({ influences, joints, weights }: Skin, v: number, sign: number) => {
    for (let n = v * influences; n < (v + 1) * influences; n++) {
      difference.set(joints[n], (difference.get(joints[n]) ?? 0) + sign * weights[n]);
    }
  };
  add(a, i, 1);
  add(b, j, -1);
  return [...difference.values()].every((value) => Math.abs(value) <= SAME_WEIGHT);
}

/** `slack` es lo que se puede haber movido un punto sin que cuente. */
export function isSameMesh(before: MeshData, after: MeshData, slack: number): boolean {
  if (!before.triangles.length || !after.triangles.length) return before.triangles.length === after.triangles.length;
  const place = weld([before.positions]).ids[0];
  const nearest = nearestIn([before.positions]);
  const isWeighted = after.skin.weights.some((weight) => weight > 0);
  let isMoved = false;
  const landing = Uint32Array.from({ length: after.positions.length / 3 }, (_, v) => {
    const [x, y, z] = after.positions.subarray(v * 3, v * 3 + 3);
    const { vertex } = nearest(x, y, z);
    isMoved ||= Math.hypot(...[x, y, z].map((value, axis) => value - before.positions[vertex * 3 + axis])) > slack;
    return place[vertex];
  });
  if (isMoved) return false;

  const waiting = new Map<string, number[][]>();
  for (const { key, corners } of facesOf(before, (v) => place[v])) {
    waiting.set(key, [...(waiting.get(key) ?? []), corners]);
  }
  for (const { key, corners } of facesOf(after, (v) => landing[v])) {
    const candidates = waiting.get(key) ?? [];
    const match = candidates.findIndex((face) =>
      face.every((from, i) => {
        const to = corners[i];
        return (
          hasSameNormal(before.normals, after.normals, from, to) &&
          isNear(before.uvs, after.uvs, from, to, 2, SAME_UV) &&
          (!isWeighted || hasSameWeights(before.skin, after.skin, from, to))
        );
      }),
    );
    if (match < 0) return false;
    candidates.splice(match, 1);
  }
  return [...waiting.values()].every((faces) => !faces.length);
}
