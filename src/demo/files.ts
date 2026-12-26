// Fabrica archivos con los formatos del juego a partir de datos propios. Los usan el ejemplo incluido y los tests: así
// se puede probar todo sin repartir nada de Capcom.
import { ENTRY, repack, writeArc, type ArcEntry } from '../formats/arc.ts';
import { floatToHalf, jamCrc, viewOf, writeString } from '../formats/bytes.ts';
import { BONE_MATRIX, BONE_RECORD, MESH_RECORD } from '../formats/model.ts';

export interface DemoMesh {
  /** Posición en la lista de materiales. */
  material: number;
  /** Tres números por vértice. */
  positions: number[];
  normals: number[];
  /** Dos números por vértice, de 0 a 1. */
  uvs: number[];
  /** Tiras de triángulos: cada una es una lista de vértices. */
  strips: number[][];
  /** Falso para una malla que el juego no dibuja (solo para tests). */
  drawn?: boolean;
}

const STRIDE = 20;
const VERTEX_TYPE = 0xa8fab018;
const HEADER = 0x84;
const BONE_MAP = 256;
const MATERIAL_NAME = 128;

/** Modelo de un solo hueso con el formato de vértice más sencillo del juego. */
export function createModel(materials: string[], meshes: DemoMesh[]): Uint8Array {
  const vertexCount = meshes.reduce((sum, mesh) => sum + mesh.positions.length / 3, 0);
  const indices: number[] = [];
  const ranges: { start: number; count: number; firstVertex: number }[] = [];
  let firstVertex = 0;
  for (const mesh of meshes) {
    const start = indices.length;
    mesh.strips.forEach((strip, i) => {
      if (i) indices.push(0xffff);
      indices.push(...strip.map((index) => index + firstVertex));
    });
    ranges.push({ start, count: indices.length - start, firstVertex });
    firstVertex += mesh.positions.length / 3;
  }

  const materialsAt = HEADER + BONE_RECORD + 2 * BONE_MATRIX + BONE_MAP;
  const meshesAt = materialsAt + MATERIAL_NAME * materials.length;
  const verticesAt = meshesAt + MESH_RECORD * meshes.length;
  const indicesAt = verticesAt + STRIDE * vertexCount;
  const out = new Uint8Array(indicesAt + 2 * indices.length);
  const view = viewOf(out);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of meshes) {
    positions.forEach((value, i) => {
      min[i % 3] = Math.min(min[i % 3], value);
      max[i % 3] = Math.max(max[i % 3], value);
    });
  }
  const scale = Math.max(...max.map((value, axis) => value - min[axis]));

  writeString(out, 0, 'MOD');
  view.setUint16(4, 212, true);
  view.setUint16(6, 1, true);
  view.setUint16(8, meshes.length, true);
  view.setUint16(10, materials.length, true);
  [HEADER, 0, materialsAt, meshesAt, verticesAt, indicesAt].forEach((at, i) => view.setUint32(36 + 4 * i, at, true));
  min.forEach((value, axis) => view.setFloat32(80 + 4 * axis, value, true));
  max.forEach((value, axis) => view.setFloat32(96 + 4 * axis, value, true));

  // Matriz del hueso (identidad) y su inversa, que es la que lleva la escala de las posiciones.
  const local = HEADER + BONE_RECORD;
  for (let i = 0; i < 4; i++) {
    view.setFloat32(local + 20 * i, 1, true);
    view.setFloat32(local + BONE_MATRIX + 20 * i, i < 3 ? scale : 1, true);
  }
  materials.forEach((name, i) => writeString(out, materialsAt + MATERIAL_NAME * i, name));

  let vertexAt = verticesAt;
  meshes.forEach((mesh, m) => {
    const at = meshesAt + MESH_RECORD * m;
    const count = mesh.positions.length / 3;
    view.setUint16(at, mesh.drawn === false ? 0xe4c0 : 0xefff, true);
    view.setUint16(at + 2, count, true);
    view.setUint32(at + 4, (0xff000000 | (mesh.material << 12)) >>> 0, true);
    out[at + 10] = STRIDE;
    view.setUint32(at + 12, ranges[m].firstVertex, true);
    view.setUint32(at + 20, VERTEX_TYPE, true);
    view.setUint32(at + 24, ranges[m].start, true);
    view.setUint32(at + 28, ranges[m].count, true);
    for (let v = 0; v < count; v++, vertexAt += STRIDE) {
      for (let axis = 0; axis < 3; axis++) {
        const raw = Math.round(((mesh.positions[v * 3 + axis] - min[axis]) / scale) * 32767);
        view.setInt16(vertexAt + 2 * axis, raw, true);
        view.setInt8(vertexAt + 8 + axis, Math.round(mesh.normals[v * 3 + axis] * 127));
      }
      view.setUint16(vertexAt + 16, floatToHalf(mesh.uvs[v * 2]), true);
      view.setUint16(vertexAt + 18, floatToHalf(mesh.uvs[v * 2 + 1]), true);
    }
  });
  indices.forEach((index, i) => view.setUint16(indicesAt + 2 * i, index, true));
  return out;
}

export interface DemoMaterial {
  name: string;
  texture: string;
  /** Umbral de recorte, de 0 a 255. Sin él, el material es opaco. */
  cutoff?: number;
  /** El juego lo tiñe con el pigmento de la armadura. */
  tinted?: boolean;
}

export function createMaterials(materials: DemoMaterial[]): Uint8Array {
  const textures = [...new Set(materials.map((material) => material.texture))];
  const texturesAt = 0x1c;
  const materialsAt = texturesAt + 76 * textures.length;
  const commandsAt = materialsAt + 60 * materials.length;
  const out = new Uint8Array(commandsAt + 12 * materials.length);
  const view = viewOf(out);
  writeString(out, 0, 'MRL');
  [0x22, materials.length, textures.length, 0, texturesAt, materialsAt].forEach((v, i) => view.setUint32(4 + 4 * i, v, true));
  textures.forEach((name, i) => {
    view.setUint32(texturesAt + 76 * i, ENTRY.texture, true);
    writeString(out, texturesAt + 76 * i + 12, name);
  });
  materials.forEach(({ name, texture, cutoff, tinted }, i) => {
    const at = materialsAt + 60 * i;
    const command = commandsAt + 12 * i;
    view.setUint32(at + 4, jamCrc(name), true);
    view.setUint32(at + 12, 0x62b2d186, true);
    view.setUint32(at + 24, tinted ? 0x00200001 : 1, true);
    view.setUint32(at + 28, cutoff === undefined ? 0 : 0x01000000 | (cutoff << 8), true);
    view.setUint32(at + 52, command, true);
    view.setUint32(command, 3, true);
    view.setUint32(command + 4, textures.indexOf(texture) + 1, true);
    view.setUint32(command + 8, 0xcd06f371, true);
  });
  return out;
}

export function createArc(files: { name: string; type: number; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  return writeArc(files.map(({ name, type, data }): ArcEntry => repack({ name, type, sizeAndFlags: 0x40000000 }, data)));
}
