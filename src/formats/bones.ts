import { BONE_MATRIX, BONE_RECORD, type ModelFile } from './model.ts';

export interface Bone {
  /** Su puesto en la lista, o `null` si no cuelga de ninguno. */
  parent: number | null;
  /** Pasa del modelo al hueso, en cuatro filas de cuatro y con el movimiento en la última. Ya sin la caja dentro. */
  inverse: number[];
}

const NO_PARENT = 255;

export function readBones({ bytes, view, boneCount, bonesAt, inversesAt, min, extent }: ModelFile): Bone[] {
  return Array.from({ length: boneCount }, (_, i) => {
    const cell = (row: number, column: number) => view.getFloat32(inversesAt + BONE_MATRIX * i + 16 * row + 4 * column, true);
    const inverse = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    for (let column = 0; column < 3; column++) {
      let moved = cell(3, column);
      for (let row = 0; row < 3; row++) {
        inverse[4 * row + column] = cell(row, column) / extent;
        moved -= min[row] * inverse[4 * row + column];
      }
      inverse[12 + column] = moved;
    }
    const parent = bytes[bonesAt + BONE_RECORD * i + 1];
    return { parent: parent === NO_PARENT ? null : parent, inverse };
  });
}

/** Un punto del modelo, visto desde el hueso. */
export const toBone = ({ inverse }: Bone, x: number, y: number, z: number): number[] =>
  [0, 1, 2].map((column) => x * inverse[column] + y * inverse[4 + column] + z * inverse[8 + column] + inverse[12 + column]);
