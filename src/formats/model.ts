// MOD (versión 212): las mallas 3D. Cabecera con el inicio de cada tabla, una ficha de 48 bytes por malla, los vértices
// (posición, normal y coordenadas de textura, según su formato) y los triángulos en tiras.
import { FormatError, hasMagic, readString, viewOf } from './bytes.ts';
import { RESTART, toTriangles } from './strips.ts';
import { LAYOUTS, readNormal, readSkin, readUv, type Skin, type VertexLayout } from './vertex.ts';

const VERSION = 212;
const MATERIAL_NAME = 128;
export const MESH_RECORD = 48;
export const BONE_RECORD = 24;
export const BONE_MATRIX = 64;
/** Cada malla tiene unas cuantas cajas, una por hueso, con las que el juego sabe si se ve en pantalla. */
export const VISIBILITY_BOX = 144;

/** Primer campo de la ficha: en qué pasadas se dibuja la malla. Sin `drawn` no se ve: sirve para sombras o para tapar. */
const PASS = { drawn: 1, textured: 2, solid: 4 };

export interface Mesh {
  /** Su puesto entre todas las mallas del archivo, contando las que no se dibujan. */
  index: number;
  /** Posición en `Model.materials`. */
  material: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Opacidad por vértice, solo en destellos y estelas. */
  alphas: Float32Array | null;
  triangles: Uint32Array;
}

export interface Model {
  /** Nombres de los materiales. Sus propiedades están en el archivo de materiales (ver `materials.ts`). */
  materials: string[];
  meshes: Mesh[];
}

/** La ficha de una malla, con las posiciones ya calculadas desde el principio del archivo. */
export interface MeshRecord {
  index: number;
  isDrawn: boolean;
  /** No se ve ni lleva textura: es la forma simplificada de todo su grupo. */
  isSilhouette: boolean;
  /** Opaca. No lo son los destellos ni las estelas. */
  isSolid: boolean;
  /** Las piezas que el juego enseña y esconde a la vez, como cada modo de un hacha espada. */
  group: number;
  material: number;
  /** Dónde tiene cada cosa, o `undefined` si el formato no se conoce. */
  layout: VertexLayout | undefined;
  /** Sin textura: solo sirve para tapar grietas (ver `seams.ts`). */
  isSeam: boolean;
  count: number;
  stride: number;
  firstVertex: number;
  verticesAt: number;
  indicesAt: number;
  indexCount: number;
  /** Cuántas cajas de visibilidad tiene. */
  boxCount: number;
}

export interface ModelFile {
  bytes: Uint8Array;
  view: DataView;
  boneCount: number;
  bonesAt: number;
  /** Matrices inversas de los huesos. Llevan dentro la escala y la esquina de las posiciones. */
  inversesAt: number;
  /** Donde acaban las fichas de las mallas y empiezan las cajas de visibilidad. */
  boxesAt: number;
  min: number[];
  /** Lo que mide la caja de las posiciones, igual en los tres ejes. */
  extent: number;
  records: MeshRecord[];
}

/** Las posiciones son enteros de 0 a este número. */
export const POSITION_STEPS = 32767;

/** Lee la cabecera y las fichas de las mallas. */
export function openModel(bytes: Uint8Array): ModelFile {
  const view = viewOf(bytes);
  if (!hasMagic(bytes, 'MOD') || view.getUint16(4, true) !== VERSION) {
    throw new FormatError('El modelo no tiene la cabecera de MHGU.');
  }
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const f32 = (at: number) => view.getFloat32(at, true);

  const boneCount = u16(6);
  const bonesAt = u32(36);
  // Las posiciones se colocan desde la esquina de la caja que envuelve el modelo, y se estiran con la escala que guarda
  // la matriz inversa del primer hueso (detrás de los huesos y de sus matrices).
  const inversesAt = bonesAt + boneCount * (BONE_RECORD + BONE_MATRIX);
  const [meshesAt, verticesAt, indicesAt] = [u32(48), u32(52), u32(56)];
  const records = Array.from({ length: u16(8) }, (_, index): MeshRecord => {
    const at = meshesAt + MESH_RECORD * index;
    const stride = bytes[at + 10];
    const firstVertex = u32(at + 12);
    const layout = LAYOUTS[u32(at + 20)] as VertexLayout | undefined;
    const passes = u16(at);
    const isSeam = !layout?.uvs.length;
    const record = {
      index,
      isDrawn: (passes & PASS.drawn) !== 0,
      isSilhouette: !isSeam && (passes & (PASS.drawn | PASS.textured)) === 0,
      isSolid: (passes & PASS.solid) !== 0,
      group: u32(at + 4) & 0xfff,
      material: (u32(at + 4) >>> 12) & 0xfff,
      layout,
      isSeam,
      count: u16(at + 2),
      stride,
      firstVertex,
      verticesAt: verticesAt + u32(at + 16) + stride * firstVertex,
      indicesAt: indicesAt + 2 * u32(at + 24),
      indexCount: u32(at + 28),
      boxCount: bytes[at + 37],
    };
    const end = Math.max(record.verticesAt + stride * record.count, record.indicesAt + 2 * record.indexCount);
    if (end > bytes.length) throw new FormatError('El modelo está cortado.');
    return record;
  });
  return {
    bytes,
    view,
    boneCount,
    bonesAt,
    inversesAt,
    boxesAt: meshesAt + MESH_RECORD * records.length,
    min: [f32(80), f32(84), f32(88)],
    extent: Math.hypot(f32(inversesAt), f32(inversesAt + 4), f32(inversesAt + 8)),
    records,
  };
}

export function readPositions({ view, min, extent }: ModelFile, { count, stride, verticesAt }: MeshRecord): Float32Array {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < positions.length; i++) {
    const raw = view.getInt16(verticesAt + stride * Math.floor(i / 3) + 2 * (i % 3), true);
    positions[i] = (raw * extent) / POSITION_STEPS + min[i % 3];
  }
  return positions;
}

export function readNormals({ view }: ModelFile, { count, stride, verticesAt, layout }: MeshRecord): Float32Array {
  const normals = new Float32Array(count * 3);
  if (layout) for (let v = 0; v < count; v++) normals.set(readNormal(view, verticesAt + stride * v, layout), v * 3);
  return normals;
}

/** Las tiras de una malla, contando los vértices desde el primero suyo. */
export function readStrips({ view }: ModelFile, { indicesAt, indexCount, firstVertex }: MeshRecord): Uint16Array {
  return Uint16Array.from({ length: indexCount }, (_, i) => {
    const raw = view.getUint16(indicesAt + 2 * i, true);
    return raw === RESTART ? raw : raw - firstVertex;
  });
}

export const readTriangles = (file: ModelFile, record: MeshRecord): Uint32Array => toTriangles(readStrips(file, record));

function readUvs({ view }: ModelFile, { layout, count, stride, verticesAt }: MeshRecord): Float32Array {
  const uvs = new Float32Array(count * 2);
  if (layout?.uvs.length) for (let v = 0; v < count; v++) uvs.set(readUv(view, verticesAt + stride * v + layout.uvs[0]), v * 2);
  return uvs;
}

/** Todo lo que hace falta para volver a escribir una malla. */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  skin: Skin;
  triangles: Uint32Array;
}

/** Lee una malla entera. Las costuras no tienen coordenadas de textura: salen a cero. */
export function readMeshData(file: ModelFile, record: MeshRecord): MeshData {
  const { layout, count, stride, verticesAt } = record;
  if (!layout) throw new FormatError('El modelo tiene una malla en un formato desconocido.');
  return {
    positions: readPositions(file, record),
    normals: readNormals(file, record),
    uvs: readUvs(file, record),
    skin: readSkin(file.view, verticesAt, stride, count, layout),
    triangles: readTriangles(file, record),
  };
}

/** Lee un modelo. Devuelve solo las mallas que el juego dibuja con textura. */
export function readModel(bytes: Uint8Array): Model {
  const file = openModel(bytes);
  const { view, records } = file;
  const meshes: Mesh[] = [];
  for (const record of records) {
    const { index, layout, count, stride, material } = record;
    if (!record.isDrawn || !layout || record.isSeam) continue;
    const { alpha } = layout;
    meshes.push({
      index,
      material,
      positions: readPositions(file, record),
      normals: readNormals(file, record),
      uvs: readUvs(file, record),
      alphas:
        alpha === undefined ? null : Float32Array.from({ length: count }, (_, v) => bytes[record.verticesAt + stride * v + alpha] / 255),
      triangles: readTriangles(file, record),
    });
  }

  const materialsAt = view.getUint32(44, true);
  const materials = Array.from({ length: view.getUint16(10, true) }, (_, i) =>
    readString(bytes, materialsAt + MATERIAL_NAME * i, MATERIAL_NAME),
  );
  return { materials, meshes };
}
