// Las mallas que no se ven dependen de las que sí: cada grupo de piezas tiene una silueta, y cada pieza, sus costuras. Si
// cambia una pieza, hay que rehacer las que dependen de ella para que la sombra y lo que tapa sigan cuadrando.
import { weld } from './geometry.ts';
import type { MeshData, MeshRecord } from './model.ts';
import { sewSeams } from './seams.ts';

/** La silueta de un grupo se numera desde aquí. En unos pocos modelos lleva el mismo número que su grupo. */
const SILHOUETTES = 100;

export const EMPTY_MESH: MeshData = {
  positions: new Float32Array(),
  normals: new Float32Array(),
  uvs: new Float32Array(),
  skin: { influences: 1, joints: new Uint8Array(), weights: new Float32Array() },
  triangles: new Uint32Array(),
};

/** Junta varias mallas en una. */
export function mergeMeshes(meshes: MeshData[]): MeshData {
  const total = meshes.reduce((sum, { positions }) => sum + positions.length / 3, 0);
  const influences = Math.max(1, ...meshes.map(({ skin }) => skin.influences));
  const out: MeshData = {
    positions: new Float32Array(total * 3),
    normals: new Float32Array(total * 3),
    uvs: new Float32Array(total * 2),
    skin: { influences, joints: new Uint8Array(total * influences), weights: new Float32Array(total * influences) },
    triangles: new Uint32Array(meshes.reduce((sum, { triangles }) => sum + triangles.length, 0)),
  };
  let [first, corner] = [0, 0];
  for (const { positions, normals, uvs, skin, triangles } of meshes) {
    out.positions.set(positions, first * 3);
    out.normals.set(normals, first * 3);
    out.uvs.set(uvs, first * 2);
    skin.joints.forEach((joint, i) => {
      const at = (first + Math.floor(i / skin.influences)) * influences + (i % skin.influences);
      out.skin.joints[at] = joint;
      out.skin.weights[at] = skin.weights[i];
    });
    for (const v of triangles) out.triangles[corner++] = v + first;
    first += positions.length / 3;
  }
  return out;
}

/** Deja un solo vértice por punto, con la normal media. A una sombra le basta, y así no tiene aristas que coser. */
function smooth(mesh: MeshData): MeshData {
  const place = weld([mesh.positions]).ids[0];
  const { influences, joints, weights } = mesh.skin;
  const first: number[] = [];
  const order = new Map<number, number>();
  const landing = Uint32Array.from(place, (id, v) => {
    if (!order.has(id)) order.set(id, first.push(v) - 1);
    return order.get(id)!;
  });
  const normals = new Float32Array(first.length * 3);
  mesh.normals.forEach((value, i) => (normals[landing[Math.floor(i / 3)] * 3 + (i % 3)] += value));
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(...normals.subarray(i, i + 3)) || 1;
    for (let axis = 0; axis < 3; axis++) normals[i + axis] /= length;
  }
  const pick = (values: Float32Array | Uint8Array, size: number) => first.flatMap((v) => [...values.subarray(v * size, (v + 1) * size)]);
  return {
    positions: Float32Array.from(pick(mesh.positions, 3)),
    normals,
    uvs: Float32Array.from(pick(mesh.uvs, 2)),
    skin: { influences, joints: Uint8Array.from(pick(joints, influences)), weights: Float32Array.from(pick(weights, influences)) },
    triangles: mesh.triangles.map((v) => landing[v]),
  };
}

/** Añade a las mallas cambiadas las que dependen de ellas. `read` lee del archivo las que siguen como estaban. */
export function withFollowers(
  records: MeshRecord[],
  changed: ReadonlyMap<number, MeshData>,
  read: (record: MeshRecord) => MeshData,
): Map<number, MeshData> {
  const meshes = new Map(changed);
  const latest = (record: MeshRecord) => meshes.get(record.index) ?? read(record);
  const remake = (record: MeshRecord, sources: MeshRecord[], make: (whole: MeshData) => MeshData | null) => {
    if (!sources.some(({ index }) => meshes.has(index))) return;
    meshes.set(record.index, make(mergeMeshes(sources.map(latest))) ?? EMPTY_MESH);
  };

  // Primero las siluetas, que también pueden llevar costuras.
  for (const record of records) {
    if (!record.isSilhouette) continue;
    const group = record.group % SILHOUETTES;
    const sources = records.filter((other) => other.isDrawn && other.isSolid && !other.isSeam && other.group === group);
    remake(record, sources, smooth);
  }
  for (const record of records) {
    if (!record.isSeam || !record.layout) continue;
    const { material, group } = record;
    remake(record, records.filter((other) => !other.isSeam && other.material === material && other.group === group), sewSeams);
  }
  return meshes;
}
