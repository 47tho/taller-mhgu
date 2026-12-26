// Las costuras. Donde dos caras se tocan sin compartir la normal (una arista viva), el vértice está repetido: uno para cada
// cara. Cuando el juego hincha la superficie se abriría una grieta, así que lleva otra malla con triángulos aplastados que
// la tapan. Si cambia la pieza, hay que volver a coserla.
import { weld } from './geometry.ts';
import type { MeshData } from './model.ts';

/** Con dos normales así de parecidas no se abre ninguna grieta. */
const SAME = 0.999;

/** Devuelve la malla que cose a otra, o `null` si no hace falta. */
export function sewSeams({ positions, normals, skin, triangles }: MeshData): MeshData | null {
  const { ids } = weld([positions]);
  const place = ids[0];
  const isSame = (a: number, b: number) =>
    a === b || normals[a * 3] * normals[b * 3] + normals[a * 3 + 1] * normals[b * 3 + 1] + normals[a * 3 + 2] * normals[b * 3 + 2] > SAME;

  const waiting = new Map<string, [number, number]>();
  const sewn: number[] = [];
  // En cada vértice, por dónde sigue el agujero que dejan las costuras que llegan a él.
  const around = new Map<number, number>();
  for (let i = 0; i < triangles.length; i++) {
    const [a, b] = [triangles[i], triangles[i % 3 === 2 ? i - 2 : i + 1]];
    if (place[a] === place[b]) continue;
    const other = waiting.get(`${place[b]},${place[a]}`);
    if (!other) {
      waiting.set(`${place[a]},${place[b]}`, [a, b]);
      continue;
    }
    waiting.delete(`${place[b]},${place[a]}`);
    // La cara vecina recorre el mismo lado al revés.
    const [b2, a2] = other;
    if (isSame(a, a2) && isSame(b, b2)) continue;
    if (a !== a2) sewn.push(b, a, a2);
    if (b !== b2) sewn.push(b, a2, b2);
    if (a !== a2) around.set(a2, a);
    if (b !== b2) around.set(b, b2);
  }

  // Donde se juntan tres o más queda un agujero en la esquina: se tapa con un abanico.
  for (const start of around.keys()) {
    const ring = [start];
    for (let v = around.get(start); v !== undefined && v !== start && ring.length < 32; v = around.get(v)) ring.push(v);
    for (const v of ring) around.delete(v);
    for (let i = 2; i < ring.length; i++) sewn.push(ring[0], ring[i - 1], ring[i]);
  }
  if (!sewn.length) return null;

  const used = [...new Set(sewn)];
  const order = new Map(used.map((v, i) => [v, i]));
  const { influences } = skin;
  const pick = (values: Float32Array, size: number) => Float32Array.from(used.flatMap((v) => [...values.subarray(v * size, (v + 1) * size)]));
  return {
    positions: pick(positions, 3),
    normals: pick(normals, 3),
    uvs: new Float32Array(used.length * 2),
    skin: {
      influences,
      joints: Uint8Array.from(used.flatMap((v) => [...skin.joints.subarray(v * influences, (v + 1) * influences)])),
      weights: pick(skin.weights, influences),
    },
    triangles: Uint32Array.from(sewn, (v) => order.get(v)!),
  };
}
