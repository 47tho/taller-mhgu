// Lo que ocupa una malla, medido desde cada hueso que la mueve. El juego lo usa para saber si se ve en pantalla.
import { toBone, type Bone } from './bones.ts';
import { viewOf } from './bytes.ts';
import { VISIBILITY_BOX, type MeshData } from './model.ts';
import { MIN_WEIGHT } from './vertex.ts';

export interface Reach {
  bone: number;
  min: number[];
  max: number[];
  center: number[];
  /** Desde el centro de la caja hasta el vértice más lejano. */
  radius: number;
  /** Desde el hueso hasta el vértice más lejano. */
  farthest: number;
}

const distance = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function measureReach(bones: Bone[], { positions, skin: { influences, joints, weights } }: MeshData): Reach[] {
  const points = new Map<number, number[][]>();
  joints.forEach((bone, i) => {
    if (weights[i] < MIN_WEIGHT) return;
    const at = Math.floor(i / influences) * 3;
    const point = toBone(bones[bone], positions[at], positions[at + 1], positions[at + 2]);
    const list = points.get(bone);
    if (list) list.push(point);
    else points.set(bone, [point]);
  });
  return [...points]
    .sort(([a], [b]) => a - b)
    .map(([bone, list]) => {
      const min = [0, 1, 2].map((axis) => list.reduce((least, point) => Math.min(least, point[axis]), Infinity));
      const max = [0, 1, 2].map((axis) => list.reduce((most, point) => Math.max(most, point[axis]), -Infinity));
      const center = min.map((value, axis) => (value + max[axis]) / 2);
      const farthestFrom = (from: number[]) => list.reduce((most, point) => Math.max(most, distance(point, from)), 0);
      return { bone, min, max, center, radius: farthestFrom(center), farthest: farthestFrom([0, 0, 0]) };
    });
}

export function writeReach(reach: Reach[]): Uint8Array {
  const out = new Uint8Array(VISIBILITY_BOX * reach.length);
  const view = viewOf(out);
  reach.forEach(({ bone, min, max, center, radius }, i) => {
    const at = VISIBILITY_BOX * i;
    const write = (offset: number, values: number[]) => values.forEach((value, n) => view.setFloat32(at + offset + 4 * n, value, true));
    view.setUint32(at, bone, true);
    write(16, [...center, radius]);
    write(32, min);
    write(48, max);
    // Y otra vez como caja que se puede girar: los tres ejes, el centro y la mitad de cada lado. Esta va sin girar.
    write(64, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...center, 1]);
    write(128, max.map((value, axis) => value - center[axis]));
  });
  return out;
}
