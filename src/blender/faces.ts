// Las caras que se llevan a Blender, repartidas de forma que no pierda ninguna.
import { Vector3 } from 'three';
import type { MeshData } from '../formats/model.ts';

/** Una cara con menos altura que esto, en proporción a su lado más largo, es una raya: no se ve. */
const FLAT = 1e-4;

const pointAt = (positions: Float32Array, v: number): Vector3 => new Vector3().fromArray(positions, v * 3);

/** Hacia dónde mira una cara, o `null` si está aplastada. */
export function faceNormal(positions: Float32Array, corners: number[]): Vector3 | null {
  const [a, b, c] = corners.map((v) => pointAt(positions, v));
  const longest = Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a));
  const normal = b.sub(a).cross(c.sub(a));
  return normal.length() > FLAT * longest ? normal.normalize() : null;
}

interface Face {
  corners: number[];
  normal: Vector3;
}

/**
 * Blender guarda cada normal respecto a la media de las caras de ese vértice. Si las caras se anulan (un pliegue cerrado) o
 * la media coincide con una arista (una punta muy afilada), la pierde.
 */
function findFragile(positions: Float32Array, faces: Face[]): Set<number> {
  const around = new Map<number, { sum: Vector3; edges: Vector3[] }>();
  for (const { corners, normal } of faces) {
    corners.forEach((v, i) => {
      const edges = [1, 2].map((step) => pointAt(positions, corners[(i + step) % 3]).sub(pointAt(positions, v)).normalize());
      const vertex = around.get(v) ?? { sum: new Vector3(), edges: [] };
      vertex.sum.addScaledVector(normal, edges[0].angleTo(edges[1]));
      vertex.edges.push(...edges);
      around.set(v, vertex);
    });
  }
  const isFragile = ({ sum, edges }: { sum: Vector3; edges: Vector3[] }) =>
    sum.length() < 0.1 || edges.some((edge) => Math.abs(edge.dot(sum)) > 0.99 * sum.length());
  return new Set([...around].filter(([, vertex]) => isFragile(vertex)).map(([v]) => v));
}

/**
 * Deja solo las caras que se ven. En los vértices frágiles, cada cara se lleva el suyo; y las caras repetidas también,
 * porque Blender borra la segunda. Devuelve los triángulos y de qué vértice sale cada uno de los nuevos.
 */
export function splitFaces({ positions, triangles }: Pick<MeshData, 'positions' | 'triangles'>): { triangles: Uint32Array; vertices: number[] } {
  const faces: Face[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [...triangles.subarray(t, t + 3)];
    const normal = faceNormal(positions, corners);
    if (normal) faces.push({ corners, normal });
  }
  const fragile = findFragile(positions, faces);
  const seen = new Set<string>();
  const order = new Map<number, number>();
  const vertices: number[] = [];
  const out = faces.flatMap(({ corners }) => {
    const key = [...corners].sort((a, b) => a - b).join();
    const isRepeated = seen.has(key);
    seen.add(key);
    return corners.map((v) => {
      if (isRepeated || fragile.has(v)) return vertices.push(v) - 1;
      if (!order.has(v)) order.set(v, vertices.push(v) - 1);
      return order.get(v)!;
    });
  });
  return { triangles: Uint32Array.from(out), vertices };
}
