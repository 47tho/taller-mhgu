// Utilidades para leer y escribir datos binarios. No dependen del navegador: también sirven en Node y en los tests.

/** El archivo no tiene la forma esperada. El mensaje se enseña tal cual en pantalla. */
export class FormatError extends Error {
  override name = 'FormatError';
}

/** Imagen RGBA de 8 bits por canal, por filas y desde arriba a la izquierda (como `ImageData`). */
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

const latin1 = new TextDecoder('latin1');

/** Texto terminado en cero que ocupa como mucho `max` bytes. */
export function readString(bytes: Uint8Array, offset: number, max: number): string {
  let end = offset;
  while (end < offset + max && end < bytes.length && bytes[end] !== 0) end++;
  return latin1.decode(bytes.subarray(offset, end));
}

/** Escribe texto ASCII. El hueco debe estar ya a cero. */
export function writeString(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}

export function hasMagic(bytes: Uint8Array, magic: string): boolean {
  return bytes.length > magic.length && readString(bytes, 0, magic.length) === magic;
}

/** Medio flotante (16 bits) a número. El juego guarda así las coordenadas de textura. */
export function halfToFloat(half: number): number {
  const sign = half >> 15 ? -1 : 1;
  const exponent = (half >> 10) & 31;
  const fraction = half & 1023;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** Número a medio flotante. */
export function floatToHalf(value: number): number {
  const sign = value < 0 ? 0x8000 : 0;
  const size = Math.abs(value);
  if (size < 2 ** -24) return sign;
  const exponent = Math.max(-14, Math.floor(Math.log2(size)));
  const fraction = Math.round((size / 2 ** exponent - (size < 2 ** -14 ? 0 : 1)) * 1024);
  return sign | ((size < 2 ** -14 ? 0 : exponent + 15) * 1024 + fraction);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crcOf(length: number, byteAt: (i: number) => number): number {
  let crc = 0xffffffff;
  for (let i = 0; i < length; i++) crc = crcTable[(crc ^ byteAt(i)) & 255] ^ (crc >>> 8);
  return crc;
}

/** JAMCRC (un CRC-32 sin invertir al final): así nombra MT Framework los materiales y las clases. */
export const jamCrc = (text: string): number => crcOf(text.length, (i) => text.charCodeAt(i)) >>> 0;

/** El CRC-32 de toda la vida, el de los PNG. */
export const crc32 = (bytes: Uint8Array): number => ~crcOf(bytes.length, (i) => bytes[i]) >>> 0;
