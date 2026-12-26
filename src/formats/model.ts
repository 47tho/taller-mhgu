// MOD (versión 212): las mallas 3D. Cabecera con el inicio de cada tabla, una ficha de 48 bytes por malla, los vértices
// (posición, normal y coordenadas de textura, según su formato) y los triángulos en tiras.
import { FormatError, halfToFloat, hasMagic, readString, viewOf } from './bytes.ts';

const VERSION = 212;
const MATERIAL_NAME = 128;
export const MESH_RECORD = 48;
export const BONE_RECORD = 24;
export const BONE_MATRIX = 64;
/** Marca de fin de tira en la lista de triángulos. */
const RESTART = 0xffff;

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
  const view = viewOf(bytes);
  if (!hasMagic(bytes, 'MOD') || view.getUint16(4, true) !== VERSION) {
    throw new FormatError('El modelo no tiene la cabecera de MHGU.');
  }
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const f32 = (at: number) => view.getFloat32(at, true);

  const meshCount = u16(8);
  const materialCount = u16(10);
  const [materialsAt, meshesAt, verticesAt, indicesAt] = [u32(44), u32(48), u32(52), u32(56)];

  // Las posiciones son enteros de 0 a 32767. Se colocan desde la esquina de la caja que envuelve el modelo, y se
  // estiran con la escala que guarda la matriz inversa del primer hueso (detrás de los huesos y de sus matrices).
  const min = [f32(80), f32(84), f32(88)];
  const inverse = u32(36) + u16(6) * (BONE_RECORD + BONE_MATRIX);
  const scale = Math.hypot(f32(inverse), f32(inverse + 4), f32(inverse + 8)) / 32767;

  const meshes: Mesh[] = [];
  for (let m = 0; m < meshCount; m++) {
    const record = meshesAt + MESH_RECORD * m;
    const layout = LAYOUTS[u32(record + 20)];
    if (!layout || !(u16(record) & DRAWN)) continue;

    const count = u16(record + 2);
    const stride = bytes[record + 10];
    const firstVertex = u32(record + 12);
    const start = verticesAt + u32(record + 16) + stride * firstVertex;
    if (start + stride * count > bytes.length) throw new FormatError('El modelo está cortado.');

    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const alphas = layout.alpha === undefined ? null : new Float32Array(count);
    for (let v = 0; v < count; v++) {
      const at = start + stride * v;
      for (let axis = 0; axis < 3; axis++) {
        positions[v * 3 + axis] = view.getInt16(at + 2 * axis, true) * scale + min[axis];
        normals[v * 3 + axis] = view.getInt8(at + 8 + axis) / 127;
      }
      uvs[v * 2] = halfToFloat(u16(at + layout.uv));
      uvs[v * 2 + 1] = halfToFloat(u16(at + layout.uv + 2));
      if (alphas) alphas[v] = bytes[at + layout.alpha!] / 255;
    }
    const triangles = unrollStrips(view, indicesAt + 2 * u32(record + 24), u32(record + 28), firstVertex);
    meshes.push({ material: (u32(record + 4) >>> 12) & 0xfff, positions, normals, uvs, alphas, triangles });
  }

  const materials = Array.from({ length: materialCount }, (_, i) =>
    readString(bytes, materialsAt + MATERIAL_NAME * i, MATERIAL_NAME),
  );
  return { materials, meshes };
}
