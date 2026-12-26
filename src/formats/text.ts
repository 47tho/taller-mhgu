// GMD: los textos del juego (nombres, descripciones…) de un idioma, uno detrás de otro y separados por un cero.
import { FormatError, hasMagic, viewOf, writeString } from './bytes.ts';

const HEADER = 0x28;

export function readTexts(bytes: Uint8Array): string[] {
  if (!hasMagic(bytes, 'GMD')) throw new FormatError('El archivo de textos no tiene la cabecera de MHGU.');
  const view = viewOf(bytes);
  const count = view.getUint32(0x18, true);
  const size = view.getUint32(0x20, true);
  const nameLength = view.getUint32(0x24, true);
  const start = HEADER + nameLength + 1;
  return new TextDecoder().decode(bytes.subarray(start, start + size)).split('\0').slice(0, count);
}

/** Fabrica un archivo de textos (para el ejemplo y los tests). */
export function createTexts(name: string, texts: string[]): Uint8Array {
  const body = new TextEncoder().encode(texts.map((text) => `${text}\0`).join(''));
  const out = new Uint8Array(HEADER + name.length + 1 + body.length);
  const view = viewOf(out);
  writeString(out, 0, 'GMD');
  view.setUint32(0x18, texts.length, true);
  view.setUint32(0x20, body.length, true);
  view.setUint32(0x24, name.length, true);
  writeString(out, HEADER, name);
  out.set(body, HEADER + name.length + 1);
  return out;
}
