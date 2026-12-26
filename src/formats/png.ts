import { crc32, viewOf, writeString, type Picture } from './bytes.ts';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function chunk(name: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12);
  const view = viewOf(out);
  view.setUint32(0, data.length);
  writeString(out, 4, name);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

/** Guarda una imagen en PNG. Sin el lienzo del navegador, que estropea el color de los píxeles transparentes. */
export async function encodePng({ width, height, data }: Picture, hasAlpha: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const channels = hasAlpha ? 4 : 3;
  const row = 1 + width * channels;
  const raw = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    // Cada píxel se apunta como la diferencia con el de su izquierda: así se comprime mejor.
    raw[row * y] = 1;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < channels; c++) {
        const at = (y * width + x) * 4 + c;
        raw[row * y + 1 + x * channels + c] = data[at] - (x ? data[at - 4] : 0);
      }
    }
  }
  const header = new Uint8Array(13);
  viewOf(header).setUint32(0, width);
  viewOf(header).setUint32(4, height);
  header.set([8, hasAlpha ? 6 : 2], 8);
  const packed = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
  const file = new Blob([Uint8Array.from(SIGNATURE), chunk('IHDR', header), chunk('IDAT', new Uint8Array(packed)), chunk('IEND', new Uint8Array())]);
  return new Uint8Array(await file.arrayBuffer());
}
