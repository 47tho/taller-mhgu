// MOD (versión 212): las mallas 3D. Cabecera con el inicio de cada tabla, una ficha de 48 bytes por malla, los vértices
// (posición, normal y coordenadas de textura, según su formato) y los triángulos en tiras.
import { FormatError, halfToFloat, hasMagic, readString, viewOf } from './bytes.ts';

const VERSION = 212;
const MATERIAL_NAME = 128;
export const MESH_RECORD = 48;
export const BONE_RECORD = 24;
export const BONE_MATRIX = 64;
/** Marca de fin de tira en la lista de triángulos. */
export const RESTART = 0xffff;
/** Byte del vértice en el que empieza la normal. */
export const NORMAL = 8;

/**
 * Formatos de vértice y en qué byte tienen la coordenada de textura (`uv`) y la opacidad (`alpha`). La posición está
 * siempre en 0 y la normal en 8. Los formatos que no salen aquí son siluetas para la sombra: no llevan textura.
 */
const LAYOUTS: Record<number, { uv: number; alpha?: number }> = {
  0xa8fab018: { uv: 16 },
  0xcbf6c01a: { uv: 16, alpha: 23 },
  0xd877801b: { uv: 16 },
  0x707fb01c: { uv: 16, alpha: 35 },
  0xc31f201d: { uv: 16 },
  0xa013501f: { uv: 16, alpha: 27 },
  0xb3921020: { uv: 20 },
  0x1b9a2021: { uv: 20, alpha: 39 },
  0x14d40022: { uv: 20 },
  0x64593025: { uv: 20 },
  0xbb424027: { uv: 24 },
  0xcbcf702a: { uv: 24 },
};

/** Primer campo de la ficha: en qué pasadas se dibuja la malla. Sin este bit solo sirve para sombras o para tapar. */
const DRAWN = 1;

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
  material: number;
  /** Dónde tiene cada cosa, o `undefined` si es una silueta para la sombra. */
  layout: { uv: number; alpha?: number } | undefined;
  count: number;
  stride: number;
  firstVertex: number;
  verticesAt: number;
  indicesAt: number;
  indexCount: number;
  /** Cuántas cajas de visibilidad tiene (ver `reshape.ts`). */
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
    const record = {
      index,
      isDrawn: (u16(at) & DRAWN) !== 0,
      material: (u32(at + 4) >>> 12) & 0xfff,
      layout: LAYOUTS[u32(at + 20)],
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

export function readNormals({ view }: ModelFile, { count, stride, verticesAt }: MeshRecord): Float32Array {
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < normals.length; i++) {
    normals[i] = view.getInt8(verticesAt + stride * Math.floor(i / 3) + NORMAL + (i % 3)) / 127;
  }
  return normals;
}

export const readTriangles = ({ view }: ModelFile, { indicesAt, indexCount, firstVertex }: MeshRecord): Uint32Array =>
  unrollStrips(view, indicesAt, indexCount, firstVertex);

/** Pasa las tiras a triángulos sueltos. En una tira, uno de cada dos triángulos va al revés. */
function unrollStrips(view: DataView, at: number, count: number, firstVertex: number): Uint32Array {
  const out: number[] = [];
  let a = -1;
  let b = -1;
  let flip = false;
  for (let i = 0; i < count; i++) {
    const raw = view.getUint16(at + 2 * i, true);
    if (raw === RESTART) {
      a = b = -1;
      flip = false;
      continue;
    }
    const c = raw - firstVertex;
    if (a >= 0 && b >= 0) {
      if (a !== b && b !== c && a !== c) out.push(...(flip ? [b, a, c] : [a, b, c]));
      flip = !flip;
    }
    a = b;
    b = c;
  }
  return Uint32Array.from(out);
}

/** Lee un modelo. Devuelve solo las mallas que el juego dibuja con textura. */
export function readModel(bytes: Uint8Array): Model {
  const file = openModel(bytes);
  const { view, records } = file;
  const meshes: Mesh[] = [];
  for (const record of records) {
    const { index, layout, count, stride, material } = record;
    if (!layout || !record.isDrawn) continue;
    const uvs = new Float32Array(count * 2);
    const alphas = layout.alpha === undefined ? null : new Float32Array(count);
    for (let v = 0; v < count; v++) {
      const at = record.verticesAt + stride * v;
      uvs[v * 2] = halfToFloat(view.getUint16(at + layout.uv, true));
      uvs[v * 2 + 1] = halfToFloat(view.getUint16(at + layout.uv + 2, true));
      if (alphas) alphas[v] = bytes[at + layout.alpha!] / 255;
    }
    meshes.push({
      index,
      material,
      positions: readPositions(file, record),
      normals: readNormals(file, record),
      uvs,
      alphas,
      triangles: readTriangles(file, record),
    });
  }

  const materialsAt = view.getUint32(44, true);
  const materials = Array.from({ length: view.getUint16(10, true) }, (_, i) =>
    readString(bytes, materialsAt + MATERIAL_NAME * i, MATERIAL_NAME),
  );
  return { materials, meshes };
}
