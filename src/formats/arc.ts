// .arc: el "zip" de MT Framework. Cabecera de 12 bytes, una ficha de 80 bytes por archivo y los datos con zlib.
import { unzlibSync, zlibSync } from 'fflate';
import { FormatError, hasMagic, readString, viewOf, writeString } from './bytes.ts';

/** Tipo de cada archivo de dentro (el JAMCRC del nombre de su clase en el motor). */
export const ENTRY = {
  texture: 0x241f5deb,
  material: 0x2749c8a8,
  model: 0x58a15856,
  text: 0x242bb29a,
} as const;

const HEADER = 12;
const RECORD = 80;
const NAME = 64;
const VERSION = 17;
/** El juego empieza los datos en un múltiplo de 32 KB. */
const DATA_ALIGN = 0x8000;
/** Por debajo de este tamaño sale más a cuenta leer el archivo entero de una vez. */
const SMALL = 2 * 1024 * 1024;

export interface ArcEntry {
  /** Nombre interno, con barras de Windows: `weapon\w01\one029\one029_BM`. */
  name: string;
  type: number;
  /** Tamaño sin comprimir en los 29 bits bajos y marcas del motor en los 3 altos. */
  sizeAndFlags: number;
  /** Los datos comprimidos, tal como están en el archivo. */
  packed: Uint8Array;
}

type ReadRange = (start: number, end: number) => Promise<Uint8Array>;

async function rangeReader(file: Blob): Promise<ReadRange> {
  if (file.size > SMALL) return async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer());
  const all = new Uint8Array(await file.arrayBuffer());
  return async (start, end) => all.subarray(start, end);
}

/**
 * Abre un .arc y devuelve sus archivos, aún comprimidos. Con `wanted` lee solo los que interesan: así no hay que
 * cargar los 16 MB de `resident.arc` para sacar una tabla.
 */
export async function readArc(
  file: Blob,
  wanted: (name: string, type: number) => boolean = () => true,
): Promise<ArcEntry[]> {
  const read = await rangeReader(file);
  const header = await read(0, HEADER);
  if (!hasMagic(header, 'ARC')) throw new FormatError('No es un archivo .arc de MHGU.');
  const version = viewOf(header).getUint16(4, true);
  if (version !== VERSION) {
    throw new FormatError(`Es un .arc de la versión ${version}, y MHGU usa la ${VERSION}. Puede ser de otro juego.`);
  }

  const count = viewOf(header).getUint16(6, true);
  const table = await read(HEADER, HEADER + count * RECORD);
  if (table.length < count * RECORD) throw new FormatError('El archivo .arc está cortado.');

  const view = viewOf(table);
  const entries: Promise<ArcEntry>[] = [];
  for (let i = 0; i < count; i++) {
    const at = i * RECORD;
    const name = readString(table, at, NAME);
    const type = view.getUint32(at + NAME, true);
    if (!wanted(name, type)) continue;
    const packedSize = view.getUint32(at + 68, true);
    const sizeAndFlags = view.getUint32(at + 72, true);
    const offset = view.getUint32(at + 76, true);
    if (offset + packedSize > file.size) throw new FormatError('El archivo .arc está cortado.');
    entries.push(read(offset, offset + packedSize).then((packed) => ({ name, type, sizeAndFlags, packed })));
  }
  return Promise.all(entries);
}

export function unpack(entry: ArcEntry): Uint8Array {
  try {
    return unzlibSync(entry.packed);
  } catch {
    throw new FormatError(`No se puede descomprimir «${entry.name}».`);
  }
}

/** Mete datos nuevos en una entrada, conservando su nombre, su tipo y sus marcas. */
export function repack(entry: Pick<ArcEntry, 'name' | 'type' | 'sizeAndFlags'>, data: Uint8Array): ArcEntry {
  const flags = entry.sizeAndFlags & 0xe0000000;
  return {
    name: entry.name,
    type: entry.type,
    sizeAndFlags: (flags | data.length) >>> 0,
    packed: zlibSync(data, { level: 9 }),
  };
}

export function writeArc(entries: ArcEntry[]): Uint8Array<ArrayBuffer> {
  const dataStart = Math.ceil((HEADER + entries.length * RECORD) / DATA_ALIGN) * DATA_ALIGN;
  const total = entries.reduce((size, entry) => size + entry.packed.length, dataStart);
  const out = new Uint8Array(total);
  const view = viewOf(out);
  writeString(out, 0, 'ARC');
  view.setUint16(4, VERSION, true);
  view.setUint16(6, entries.length, true);

  let offset = dataStart;
  entries.forEach((entry, i) => {
    const at = HEADER + i * RECORD;
    if (entry.name.length >= NAME) throw new FormatError(`El nombre «${entry.name}» no cabe en un .arc.`);
    writeString(out, at, entry.name);
    view.setUint32(at + NAME, entry.type, true);
    view.setUint32(at + 68, entry.packed.length, true);
    view.setUint32(at + 72, entry.sizeAndFlags, true);
    view.setUint32(at + 76, offset, true);
    out.set(entry.packed, offset);
    offset += entry.packed.length;
  });
  return out;
}
