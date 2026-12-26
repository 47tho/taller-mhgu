// TEX: cabecera de 20 bytes, una tabla con el inicio de cada tamaño (mipmaps) y los píxeles en baldosas de la Switch.
import { blockBytes, blocksAcross, decodeBlocks, encodeColor, type BlockKind } from './blocks.ts';
import { FormatError, hasMagic, viewOf, writeString, type Picture } from './bytes.ts';
import { tile, tiledSize, untile } from './swizzle.ts';

const HEADER = 20;

/** Número de formato del juego → cómo están guardados los píxeles. */
const FORMATS: Record<number, BlockKind | 'rgba8'> = {
  7: 'rgba8',
  19: 'bc1',
  20: 'bc1',
  23: 'bc3',
  24: 'bc3',
  25: 'bc4',
};

export interface TextureInfo {
  width: number;
  height: number;
  mips: number;
  format: number;
}

export function readTextureInfo(bytes: Uint8Array): TextureInfo {
  if (!hasMagic(bytes, 'TEX')) throw new FormatError('La textura no tiene la cabecera de MHGU.');
  const view = viewOf(bytes);
  const size = view.getUint32(8, true);
  return {
    mips: size & 0x3f,
    width: (size >>> 6) & 0x1fff,
    height: (size >>> 19) & 0x1fff,
    format: (view.getUint32(12, true) >>> 8) & 0xff,
  };
}

/** Medidas de un tamaño concreto: `level` 0 es la imagen completa y cada uno mide la mitad del anterior. */
function level(info: TextureInfo, index: number) {
  const kind = FORMATS[info.format];
  if (!kind) throw new FormatError(`Todavía no sé leer texturas de formato ${info.format}.`);
  const width = Math.max(1, info.width >> index);
  const height = Math.max(1, info.height >> index);
  const rowBytes = kind === 'rgba8' ? width * 4 : blocksAcross(width) * blockBytes(kind);
  const rows = kind === 'rgba8' ? height : blocksAcross(height);
  return { kind, width, height, rowBytes, rows, size: tiledSize(rowBytes, rows) };
}

function levelStart(bytes: Uint8Array, info: TextureInfo, index: number): number {
  return HEADER + 4 * info.mips + viewOf(bytes).getUint32(HEADER + 4 * index, true);
}

/** Lee la textura a tamaño completo. */
export function decodeTexture(bytes: Uint8Array): Picture {
  const info = readTextureInfo(bytes);
  const { kind, width, height, rowBytes, rows } = level(info, 0);
  const start = levelStart(bytes, info, 0);
  if (start + rowBytes * rows > bytes.length) throw new FormatError('La textura está cortada.');
  const linear = untile(bytes.subarray(start), rowBytes, rows);
  const data = kind === 'rgba8' ? new Uint8ClampedArray(linear) : decodeBlocks(kind, linear, width, height);
  return { width, height, data };
}

/** Reduce una imagen a la mitad promediando de 4 en 4 píxeles. */
export function halve(picture: Picture): Picture {
  const { width: w, height: h, data } = picture;
  const width = Math.max(1, w >> 1);
  const height = Math.max(1, h >> 1);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const x1 = Math.min(w - 1, 2 * x + 1);
      const y1 = Math.min(h - 1, 2 * y + 1);
      for (let c = 0; c < 4; c++) {
        out[(y * width + x) * 4 + c] =
          (data[(2 * y * w + 2 * x) * 4 + c] +
            data[(2 * y * w + x1) * 4 + c] +
            data[(y1 * w + 2 * x) * 4 + c] +
            data[(y1 * w + x1) * 4 + c]) /
          4;
      }
    }
  }
  return { width, height, data: out };
}

function writeLevels(bytes: Uint8Array, info: TextureInfo, picture: Picture): void {
  let current = picture;
  for (let i = 0; i < info.mips; i++) {
    const { kind, width, height, rowBytes, rows } = level(info, i);
    if (kind === 'bc4') throw new FormatError('No se puede escribir en una textura de un solo canal.');
    const tiled = bytes.subarray(levelStart(bytes, info, i));
    const linear = untile(tiled, rowBytes, rows);
    if (kind === 'rgba8') {
      for (let p = 0; p < linear.length; p += 4) linear.set(current.data.subarray(p, p + 3), p);
    } else {
      encodeColor(kind, current.data, width, height, linear);
    }
    tile(linear, rowBytes, rows, tiled);
    current = halve(current);
  }
}

/** Textura nueva con el mismo formato, tamaño y transparencia que `original`, y el color de `picture`. */
export function encodeTexture(original: Uint8Array, picture: Picture): Uint8Array {
  const info = readTextureInfo(original);
  if (picture.width !== info.width || picture.height !== info.height) {
    throw new FormatError(`La imagen debe medir ${info.width}×${info.height} y mide ${picture.width}×${picture.height}.`);
  }
  const out = original.slice();
  writeLevels(out, info, picture);
  return out;
}

/** Fabrica una textura desde cero (para el ejemplo y los tests). En BC3 queda opaca. */
export function createTexture(picture: Picture, format: number): Uint8Array {
  const { width, height } = picture;
  const mips = Math.floor(Math.log2(Math.max(width, height))) + 1;
  const info: TextureInfo = { width, height, mips, format };
  const starts: number[] = [];
  let size = 0;
  for (let i = 0; i < mips; i++) {
    starts.push(size);
    size += level(info, i).size;
  }
  const out = new Uint8Array(HEADER + 4 * mips + size);
  const view = viewOf(out);
  writeString(out, 0, 'TEX');
  view.setUint32(4, 0x200080a0, true);
  view.setUint32(8, (mips | (width << 6) | (height << 19)) >>> 0, true);
  view.setUint32(12, 0x00010001 | (format << 8), true);
  view.setUint32(16, size, true);
  starts.forEach((start, i) => view.setUint32(HEADER + 4 * i, start, true));

  const kind = FORMATS[format];
  if (kind === 'bc3') {
    // Transparencia al máximo en todos los bloques: los dos extremos a 255.
    for (let at = HEADER + 4 * mips; at < out.length; at += 16) out[at] = out[at + 1] = 255;
  } else if (kind === 'rgba8') {
    out.fill(255, HEADER + 4 * mips);
  }
  writeLevels(out, info, picture);
  return out;
}
