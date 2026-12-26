// La Switch no guarda las texturas por filas, sino en baldosas de 64 bytes × 8 filas («GOB»), apiladas en columnas de
// 1 a 16 baldosas. Aquí se pasa de una forma a la otra. Medidas siempre en bytes y en filas de bloques, no en píxeles.

const GOB_BYTES = 64;
const GOB_ROWS = 8;
const GOB_SIZE = GOB_BYTES * GOB_ROWS;
/** Dentro de una baldosa los datos van en trozos seguidos de 16 bytes. */
const RUN = 16;

/** Cuántas baldosas mide de alto cada columna: 16, y la mitad cada vez que la imagen cabe en la mitad. */
export function columnHeight(rows: number): number {
  let height = 16;
  while (height > 1 && rows <= (height / 2) * GOB_ROWS) height /= 2;
  return height;
}

/** Bytes que ocupa una imagen en baldosas (con el relleno). */
export function tiledSize(rowBytes: number, rows: number): number {
  const height = columnHeight(rows);
  return Math.ceil(rowBytes / GOB_BYTES) * Math.ceil(rows / (GOB_ROWS * height)) * height * GOB_SIZE;
}

/** Posición en baldosas del trozo de 16 bytes que empieza en la columna `x` (múltiplo de 16) y la fila `y`. */
function tiledOffset(x: number, y: number, gobsPerRow: number, height: number): number {
  const gobY = y >> 3;
  const row = y & 7;
  const inGob = x & 63;
  const gob = (Math.floor(gobY / height) * gobsPerRow + (x >> 6)) * height + (gobY % height);
  return gob * GOB_SIZE + (inGob >> 5) * 256 + (row >> 1) * 64 + ((inGob & 31) >> 4) * 32 + (row & 1) * 16;
}

/** De baldosas a filas. */
export function untile(tiled: Uint8Array, rowBytes: number, rows: number): Uint8Array {
  const gobsPerRow = Math.ceil(rowBytes / GOB_BYTES);
  const height = columnHeight(rows);
  const out = new Uint8Array(rowBytes * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rowBytes; x += RUN) {
      const from = tiledOffset(x, y, gobsPerRow, height);
      out.set(tiled.subarray(from, from + Math.min(RUN, rowBytes - x)), y * rowBytes + x);
    }
  }
  return out;
}

/** De filas a baldosas, escribiendo encima de `tiled`. */
export function tile(rowsData: Uint8Array, rowBytes: number, rows: number, tiled: Uint8Array): void {
  const gobsPerRow = Math.ceil(rowBytes / GOB_BYTES);
  const height = columnHeight(rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rowBytes; x += RUN) {
      const from = y * rowBytes + x;
      tiled.set(rowsData.subarray(from, from + Math.min(RUN, rowBytes - x)), tiledOffset(x, y, gobsPerRow, height));
    }
  }
}
