// GLB: glTF 2.0 en un solo archivo, que es lo que Blender abre y guarda sin instalar nada. Lleva un índice en JSON y,
// detrás, los números y las imágenes en binario.
import { FormatError, viewOf } from './bytes.ts';

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;

type Shape = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4';
const SHAPE_SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: unknown;
  min?: number[];
  max?: number[];
}
export interface Primitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}
export interface Node {
  name?: string;
  children?: number[];
  mesh?: number;
  skin?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
export interface Material {
  name?: string;
  doubleSided?: boolean;
  alphaMode?: string;
  alphaCutoff?: number;
  pbrMetallicRoughness?: {
    baseColorTexture?: { index: number; texCoord?: number };
    baseColorFactor?: number[];
    metallicFactor?: number;
    roughnessFactor?: number;
  };
}
/** La parte de glTF que usa el taller. */
export interface Gltf {
  asset: { version: string; generator?: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: Node[];
  meshes?: { name?: string; primitives: Primitive[] }[];
  skins?: { name?: string; joints: number[]; inverseBindMatrices?: number }[];
  materials?: Material[];
  textures?: { source?: number }[];
  images?: { name?: string; mimeType?: string; bufferView?: number }[];
  accessors?: Accessor[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
  buffers?: { byteLength: number }[];
  extensionsRequired?: string[];
}

const pad = (length: number): number => Math.ceil(length / 4) * 4;

/** Reúne los datos de un .glb. Lo que no son números ni imágenes se escribe directamente en `json`. */
export class GlbWriter {
  readonly json = {
    asset: { version: '2.0', generator: 'Taller de skins de MHGU' },
    scene: 0,
    scenes: [{ nodes: [] as number[] }],
    nodes: [] as Node[],
    meshes: [] as NonNullable<Gltf['meshes']>,
    skins: [] as NonNullable<Gltf['skins']>,
    materials: [] as Material[],
    textures: [] as NonNullable<Gltf['textures']>,
    images: [] as NonNullable<Gltf['images']>,
    accessors: [] as Accessor[],
    bufferViews: [] as NonNullable<Gltf['bufferViews']>,
    buffers: [] as NonNullable<Gltf['buffers']>,
  } satisfies Gltf;
  private readonly chunks: Uint8Array[] = [];
  private length = 0;

  /** Añade una lista de números y devuelve con qué número se la nombra. */
  addNumbers(values: Float32Array | Uint8Array | Uint32Array, type: Shape): number {
    const size = SHAPE_SIZE[type];
    const accessor: Accessor = {
      bufferView: this.addBytes(new Uint8Array(values.buffer, values.byteOffset, values.byteLength)),
      componentType: values instanceof Float32Array ? 5126 : values instanceof Uint32Array ? 5125 : 5121,
      count: values.length / size,
      type,
    };
    if (type === 'VEC3') {
      // Obligatorio en las posiciones.
      accessor.min = Array.from({ length: size }, () => Infinity);
      accessor.max = Array.from({ length: size }, () => -Infinity);
      values.forEach((value, i) => {
        accessor.min![i % size] = Math.min(accessor.min![i % size], value);
        accessor.max![i % size] = Math.max(accessor.max![i % size], value);
      });
    }
    return this.json.accessors.push(accessor) - 1;
  }

  /** Añade una imagen PNG y devuelve el número de su textura. */
  addTexture(name: string, png: Uint8Array): number {
    const source = this.json.images.push({ name, mimeType: 'image/png', bufferView: this.addBytes(png) }) - 1;
    return this.json.textures.push({ source }) - 1;
  }

  finish(): Uint8Array<ArrayBuffer> {
    this.json.buffers = [{ byteLength: this.length }];
    // Las listas vacías no están permitidas.
    const used = Object.fromEntries(Object.entries(this.json).filter(([, value]) => !Array.isArray(value) || value.length));
    const text = new TextEncoder().encode(JSON.stringify(used));
    const binaryAt = 20 + pad(text.length);
    const out = new Uint8Array(binaryAt + 8 + this.length);
    const view = viewOf(out);
    [MAGIC, 2, out.length, pad(text.length), JSON_CHUNK].forEach((value, i) => view.setUint32(4 * i, value, true));
    out.fill(0x20, 20, binaryAt);
    out.set(text, 20);
    view.setUint32(binaryAt, this.length, true);
    view.setUint32(binaryAt + 4, BINARY_CHUNK, true);
    let at = binaryAt + 8;
    for (const chunk of this.chunks) {
      out.set(chunk, at);
      at += pad(chunk.length);
    }
    return out;
  }

  private addBytes(bytes: Uint8Array): number {
    this.chunks.push(bytes);
    const view = { buffer: 0, byteOffset: this.length, byteLength: bytes.length };
    this.length += pad(bytes.length);
    return this.json.bufferViews.push(view) - 1;
  }
}

export interface GlbFile {
  json: Gltf;
  /** Los números de una lista, ya pasados a decimales si estaban guardados como enteros, y cuántos van juntos. */
  numbers(accessor: number): { values: Float64Array; size: number };
}

const COMPONENTS: Record<number, { bytes: number; read: (view: DataView, at: number) => number; top: number }> = {
  5120: { bytes: 1, read: (view, at) => view.getInt8(at), top: 127 },
  5121: { bytes: 1, read: (view, at) => view.getUint8(at), top: 255 },
  5122: { bytes: 2, read: (view, at) => view.getInt16(at, true), top: 32767 },
  5123: { bytes: 2, read: (view, at) => view.getUint16(at, true), top: 65535 },
  5125: { bytes: 4, read: (view, at) => view.getUint32(at, true), top: 1 },
  5126: { bytes: 4, read: (view, at) => view.getFloat32(at, true), top: 1 },
};

const BROKEN = 'El archivo .glb está cortado o dañado. Vuelve a exportarlo desde Blender.';

export function openGlb(bytes: Uint8Array): GlbFile {
  const view = viewOf(bytes);
  if (bytes.length < 28 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 2) {
    throw new FormatError('No es un archivo .glb. Al exportar desde Blender, elige el formato «glTF Binary (.glb)».');
  }
  let json: Gltf | null = null;
  let binary: Uint8Array = new Uint8Array();
  for (let at = 12; at + 8 <= bytes.length; ) {
    const [length, type] = [view.getUint32(at, true), view.getUint32(at + 4, true)];
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (chunk.length < length) throw new FormatError(BROKEN);
    if (type === JSON_CHUNK) {
      try {
        json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
      } catch {
        throw new FormatError(BROKEN);
      }
    } else if (type === BINARY_CHUNK) binary = chunk;
    at += 8 + pad(length);
  }
  if (!json) throw new FormatError(BROKEN);
  if (json.extensionsRequired?.some((name) => /draco|meshopt|quantization/.test(name))) {
    throw new FormatError('El modelo está comprimido. Al exportar desde Blender, desmarca «Compression».');
  }
  const { accessors = [], bufferViews = [] } = json;
  const data = viewOf(binary);

  return {
    json,
    numbers(index) {
      const accessor = accessors[index];
      const component = COMPONENTS[accessor?.componentType];
      const size = SHAPE_SIZE[accessor?.type];
      if (!component || !size || accessor.sparse) throw new FormatError(BROKEN);
      const values = new Float64Array(accessor.count * size);
      if (accessor.bufferView === undefined) return { values, size };
      const { byteOffset = 0, byteStride = component.bytes * size } = bufferViews[accessor.bufferView] ?? {};
      const start = byteOffset + (accessor.byteOffset ?? 0);
      if (accessor.count && start + byteStride * (accessor.count - 1) + component.bytes * size > binary.length) throw new FormatError(BROKEN);
      for (let i = 0; i < values.length; i++) {
        const raw = component.read(data, start + byteStride * Math.floor(i / size) + component.bytes * (i % size));
        values[i] = accessor.normalized ? Math.max(-1, raw / component.top) : raw;
      }
      return { values, size };
    },
  };
}
