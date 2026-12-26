// Cambia la forma de un modelo sin añadirle ni quitarle nada: mueve sus vértices y esconde los que se le digan. El
// archivo queda del mismo tamaño y con todo en el mismo sitio.
import { viewOf } from './bytes.ts';
import {
  BONE_MATRIX,
  BONE_RECORD,
  NORMAL,
  openModel,
  POSITION_STEPS,
  readNormals,
  readPositions,
  readTriangles,
  RESTART,
  type MeshRecord,
  type ModelFile,
} from './model.ts';

/** Una malla del archivo, se dibuje o no. */
export interface FileMesh {
  index: number;
  positions: Float32Array;
  /** `null` en las siluetas para la sombra. */
  normals: Float32Array | null;
  triangles: Uint32Array;
}

export interface NewShape {
  positions: Float32Array;
  normals: Float32Array | null;
  /** Un 1 por cada vértice que no se debe ver. Cada pieza suelta se esconde entera o nada. */
  hidden: Uint8Array;
}

/** Cada malla tiene unas cuantas cajas, una por hueso, con las que el juego sabe si se ve en pantalla. */
const BOX = 144;

/** Lo más que se ha movido un vértice de los que se ven. */
function farthestMove(before: Float32Array, { positions, hidden }: NewShape): number {
  let farthest = 0;
  for (let v = 0; v < hidden.length; v++) {
    if (hidden[v]) continue;
    const at = v * 3;
    const move = Math.hypot(positions[at] - before[at], positions[at + 1] - before[at + 1], positions[at + 2] - before[at + 2]);
    farthest = Math.max(farthest, move);
  }
  return farthest;
}

/** La caja en la que caben todos los vértices visibles. Si siguen cabiendo en la del archivo, es esa. */
function findBox({ min, extent }: ModelFile, shapes: NewShape[]): { min: number[]; max: number[]; extent: number } | null {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { positions, hidden } of shapes) {
    positions.forEach((value, i) => {
      if (hidden[Math.floor(i / 3)]) return;
      low[i % 3] = Math.min(low[i % 3], value);
      high[i % 3] = Math.max(high[i % 3], value);
    });
  }
  const slack = extent / POSITION_STEPS / 2;
  if (low.every((value, axis) => value >= min[axis] - slack && high[axis] <= min[axis] + extent + slack)) return null;
  // El juego mide la caja así: de la coordenada más baja a la más alta, sea cual sea su eje.
  return { min: low, max: high, extent: Math.max(...high) - Math.min(...low) };
}

/**
 * Pone otra caja. Las matrices inversas llevan dentro la vieja (primero estiran y mueven, y luego pasan al hueso), así que
 * hay que deshacerla y poner la nueva en cada hueso.
 */
function writeBox(file: ModelFile, view: DataView, box: { min: number[]; max: number[]; extent: number }): void {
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

/** Agranda esferas y cajas lo justo para que lo movido no desaparezca al acercarse al borde de la pantalla. */
function growBounds(file: ModelFile, view: DataView, moves: number[]): void {
  const add = (at: number, amount: number) => {
    if (amount) view.setFloat32(at, view.getFloat32(at, true) + amount, true);
  };
  const farthest = Math.max(...moves);
  add(76, farthest);
  for (let bone = 0; bone < file.boneCount; bone++) {
    const at = file.bonesAt + BONE_RECORD * bone + 4;
    // Un 0 es un hueso sin nada colgando.
    if (view.getFloat32(at, true) > 0) add(at, farthest);
  }
  let at = file.boxesAt;
  file.records.forEach(({ boxCount }, m) => {
    for (let i = 0; i < boxCount; i++, at += BOX) {
      add(at + 28, moves[m]);
      for (let axis = 0; axis < 3; axis++) {
        add(at + 32 + 4 * axis, -moves[m]);
        add(at + 48 + 4 * axis, moves[m]);
        add(at + 128 + 4 * axis, moves[m]);
      }
    }
  });
}

function writeVertices(view: DataView, record: MeshRecord, shape: NewShape, min: number[], extent: number): void {
  const { verticesAt, stride } = record;
  shape.positions.forEach((value, i) => {
    const raw = Math.round(((value - min[i % 3]) / extent) * POSITION_STEPS);
    const at = verticesAt + stride * Math.floor(i / 3);
    view.setInt16(at + 2 * (i % 3), Math.min(POSITION_STEPS, Math.max(0, raw)), true);
  });
  shape.normals?.forEach((value, i) => {
    view.setInt8(verticesAt + stride * Math.floor(i / 3) + NORMAL + (i % 3), Math.round(value * 127));
  });
}

/**
 * Esconde triángulos repitiendo un vértice vecino en su lugar: un triángulo con dos vértices iguales no se dibuja. La
 * tira sigue midiendo lo mismo, así que los demás triángulos no se dan la vuelta.
 */
function hideTriangles(view: DataView, { indicesAt, indexCount, firstVertex }: MeshRecord, hidden: Uint8Array): void {
  const at = (i: number) => indicesAt + 2 * i;
  const isHidden = (index: number) => hidden[index - firstVertex] === 1;
  for (let start = 0; start < indexCount; start++) {
    let end = start;
    while (end < indexCount && view.getUint16(at(end), true) !== RESTART) end++;
    let filler = -1;
    for (let i = start; i < end && filler < 0; i++) {
      const index = view.getUint16(at(i), true);
      if (!isHidden(index)) filler = index;
    }
    if (filler < 0 && end > start) filler = view.getUint16(at(start), true);
    for (let i = start; i < end; i++) {
      const index = view.getUint16(at(i), true);
      if (isHidden(index)) view.setUint16(at(i), filler, true);
      else filler = index;
    }
    start = end;
  }
}

/** Devuelve otro archivo con la forma cambiada. `reshape` recibe cada malla y devuelve cómo queda. */
export function reshapeModel(bytes: Uint8Array, reshape: (mesh: FileMesh) => NewShape): Uint8Array {
  const file = openModel(bytes);
  const { records } = file;
  const before = records.map((record) => readPositions(file, record));
  const shapes = records.map((record, i) =>
    reshape({
      index: record.index,
      positions: before[i],
      normals: record.layout ? readNormals(file, record) : null,
      triangles: readTriangles(file, record),
    }),
  );

  const out = bytes.slice();
  const view = viewOf(out);
  const box = findBox(file, shapes);
  if (box && Number.isFinite(box.extent)) writeBox(file, view, box);
  const { min, extent } = box && Number.isFinite(box.extent) ? box : file;
  growBounds(file, view, shapes.map((shape, i) => farthestMove(before[i], shape)));
  records.forEach((record, i) => {
    writeVertices(view, record, shapes[i], min, extent);
    if (shapes[i].hidden.includes(1)) hideTriangles(view, record, shapes[i].hidden);
  });
  return out;
}
