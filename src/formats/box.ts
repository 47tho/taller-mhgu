// La caja de un modelo: las posiciones se guardan como enteros que cuentan desde su esquina.
import { BONE_MATRIX, POSITION_STEPS, type ModelFile } from './model.ts';

export interface Box {
  min: number[];
  /** Lo que mide, igual en los tres ejes. */
  extent: number;
  /** La esquina contraria, o `null` si la caja es la que ya tenía el archivo. */
  max: number[] | null;
}

/** La caja en la que caben todos los puntos. Si caben en la del archivo es esa, y así nada pierde precisión. */
export function fitBox({ min, extent }: ModelFile, lists: Float32Array[]): Box {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const positions of lists) {
    for (let i = 0; i < positions.length; i++) {
      low[i % 3] = Math.min(low[i % 3], positions[i]);
      high[i % 3] = Math.max(high[i % 3], positions[i]);
    }
  }
  const slack = extent / POSITION_STEPS / 2;
  // Sin ningún punto, los límites son infinitos y también valen.
  if (low.every((value, axis) => value >= min[axis] - slack && high[axis] <= min[axis] + extent + slack)) {
    return { min, extent, max: null };
  }
  // El juego mide la caja así: de la coordenada más baja a la más alta, sea cual sea su eje.
  return { min: low, extent: Math.max(...high) - Math.min(...low), max: high };
}

/** Una coordenada, en los pasos con los que se guarda. */
export function toSteps(value: number, axis: number, { min, extent }: Pick<Box, 'min' | 'extent'>): number {
  return Math.min(POSITION_STEPS, Math.max(0, Math.round(((value - min[axis]) / extent) * POSITION_STEPS)));
}

/**
 * Pone otra caja en la cabecera y en los huesos. Las matrices inversas llevan dentro la vieja (primero estiran y mueven, y
 * luego pasan al hueso), así que hay que deshacerla y poner la nueva en cada hueso.
 */
export function writeBox(file: ModelFile, view: DataView, box: Box): void {
  if (!box.max) return;
  box.min.forEach((value, axis) => view.setFloat32(80 + 4 * axis, value, true));
  box.max.forEach((value, axis) => view.setFloat32(96 + 4 * axis, value, true));
  const ratio = box.extent / file.extent;
  const shift = box.min.map((value, axis) => (value - file.min[axis]) / file.extent);
  for (let bone = 0; bone < file.boneCount; bone++) {
    const at = file.inversesAt + BONE_MATRIX * bone;
    const cell = (row: number, column: number) => file.view.getFloat32(at + 16 * row + 4 * column, true);
    for (let column = 0; column < 3; column++) {
      const moved = shift.reduce((sum, amount, row) => sum + amount * cell(row, column), cell(3, column));
      for (let row = 0; row < 3; row++) view.setFloat32(at + 16 * row + 4 * column, cell(row, column) * ratio, true);
      view.setFloat32(at + 48 + 4 * column, moved, true);
    }
  }
}
