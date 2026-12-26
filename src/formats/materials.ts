// MRL: qué textura usa cada material de un modelo y cómo se mezcla con lo que tiene detrás.
import { FormatError, hasMagic, jamCrc, readString, viewOf } from './bytes.ts';

const TEXTURE_RECORD = 76;
const MATERIAL_RECORD = 60;
const COMMAND = 12;
const COMMAND_TEXTURE = 3;
/** Nombre (JAMCRC) del hueco donde el material pone su textura de color. */
const ALBEDO = 0xcd06f371;
const BLEND_ADD = 0xd3b1d;
const BLEND_ALPHA = 0x23baf;
const CUTOUT_FLAG = 0x01000000;
/** El juego tiñe este material. La marca comparte número con la cuenta de órdenes, que ocupa los 12 bits de abajo. */
const TINTED_FLAG = 0x00200000;

export type Blend =
  /** Opaco. La transparencia de la textura guarda el brillo, no huecos. */
  | 'solid'
  /** Recortado: se ve solo donde la transparencia llega a `cutoff`. */
  | 'cutout'
  /** Traslúcido. */
  | 'alpha'
  /** Suma luz: destellos y fuego. */
  | 'add';

export interface Material {
  /** Nombre interno de la textura de color, o `null` si no tiene. */
  texture: string | null;
  blend: Blend;
  /** De 0 a 1. Solo cuenta en `cutout`. */
  cutoff: number;
  /** El juego lo tiñe: en una armadura, con su pigmento. */
  tinted: boolean;
}

/** Los materiales no guardan su nombre, sino su JAMCRC: se buscan con el nombre que da el modelo. */
export type Materials = Map<number, Material>;

export const findMaterial = (materials: Materials, name: string): Material | undefined => materials.get(jamCrc(name));

/** Dónde empieza la ficha de cada material. */
function findRecords(bytes: Uint8Array): number[] {
  if (!hasMagic(bytes, 'MRL')) throw new FormatError('El archivo de materiales no tiene la cabecera de MHGU.');
  const view = viewOf(bytes);
  const [count, materialsAt] = [view.getUint32(8, true), view.getUint32(24, true)];
  return Array.from({ length: count }, (_, i) => materialsAt + MATERIAL_RECORD * i);
}

export function readMaterials(bytes: Uint8Array): Materials {
  const records = findRecords(bytes);
  const view = viewOf(bytes);
  const u32 = (at: number) => view.getUint32(at, true);
  const [textureCount, texturesAt] = [u32(12), u32(20)];

  const textures = Array.from({ length: textureCount }, (_, i) =>
    readString(bytes, texturesAt + TEXTURE_RECORD * i + 12, TEXTURE_RECORD - 12),
  );

  const materials: Materials = new Map();
  for (const at of records) {
    const blend = u32(at + 12) >>> 12;
    const flags = u32(at + 28);
    const commandCount = u32(at + 24) & 0xfff;
    const commandsAt = u32(at + 52);

    let texture: string | null = null;
    for (let c = 0; c < commandCount; c++) {
      const command = commandsAt + COMMAND * c;
      if ((u32(command) & 0xf) !== COMMAND_TEXTURE || u32(command + 8) !== ALBEDO) continue;
      // Las texturas se cuentan desde 1; el 0 es «ninguna».
      texture = textures[u32(command + 4) - 1] ?? null;
    }

    materials.set(u32(at + 4), {
      texture,
      blend:
        blend === BLEND_ADD ? 'add' : blend === BLEND_ALPHA ? 'alpha' : flags & CUTOUT_FLAG ? 'cutout' : 'solid',
      cutoff: ((flags >>> 8) & 0xff) / 255,
      tinted: (u32(at + 24) & TINTED_FLAG) !== 0,
    });
  }
  return materials;
}

/** El mismo archivo sin la marca de teñir: el juego deja cada parte con el color de su textura. */
export function withoutTint(bytes: Uint8Array): Uint8Array {
  const out = bytes.slice();
  const view = viewOf(out);
  for (const at of findRecords(out)) view.setUint32(at + 24, (view.getUint32(at + 24, true) & ~TINTED_FLAG) >>> 0, true);
  return out;
}
