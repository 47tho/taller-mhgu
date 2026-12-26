// De qué piezas sueltas está hecho un modelo. El juego no lo dice, pero se ve en los triángulos: los que comparten
// vértices son la misma pieza (la hoja, la guarda, un cuerno…).
import type { ItemModel } from '../game/item.ts';

type Point = [number, number, number];

export interface ModelPiece {
  min: Point;
  max: Point;
  area: number;
  /** En una armadura, la pieza igual del otro lado del cuerpo. */
  twin: number | null;
}

export interface Anatomy {
  /** De la más grande a la más pequeña. */
  pieces: ModelPiece[];
  /** A qué pieza pertenece cada vértice, por malla y en el orden de `ItemModel.meshes`. */
  pieceOf: Uint16Array[];
  /** Hacia dónde mira la superficie en cada vértice. Los que están en el mismo punto comparten dirección. */
  facing: Float32Array[];
  min: Point;
  max: Point;
  /** Qué eje es cada medida: el largo, el ancho y el grosor de un arma; el alto, el ancho y el fondo de una armadura. */
  axes: Point;
}

const known = new WeakMap<ItemModel, Anatomy>();

const size = ({ min, max }: { min: Point; max: Point }, axis: number): number => max[axis] - min[axis];

/** Numera los puntos del modelo: los vértices que están en el mismo sitio reciben el mismo número. */
export function weld(lists: Float32Array[]): { ids: Uint32Array[]; total: number } {
  const numbers = new Map<string, number>();
  const ids = lists.map((positions) =>
    Uint32Array.from({ length: positions.length / 3 }, (_, v) => {
      const key = `${positions[v * 3]},${positions[v * 3 + 1]},${positions[v * 3 + 2]}`;
      const id = numbers.get(key) ?? numbers.size;
      numbers.set(key, id);
      return id;
    }),
  );
  return { ids, total: numbers.size };
}

/** Junta los puntos unidos por triángulos. Devuelve, para cada punto, el que representa a su grupo. */
export function connect(ids: Uint32Array[], total: number, triangles: Uint32Array[]): Uint32Array {
  const parent = Uint32Array.from({ length: total }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  triangles.forEach((list, m) => {
    for (let t = 0; t < list.length; t += 3) {
      const [a, b, c] = [ids[m][list[t]], ids[m][list[t + 1]], ids[m][list[t + 2]]];
      // Los triángulos aplastados solo sirven para seguir la tira: no unen piezas.
      if (a === b || b === c || a === c) continue;
      parent[root(a)] = root(b);
      parent[root(b)] = root(c);
    }
  });
  return parent.map((_, i) => root(i));
}

const emptyBox = (): { min: Point; max: Point } => ({
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
});

function include(box: { min: Point; max: Point }, positions: Float32Array, v: number): void {
  for (let axis = 0; axis < 3; axis++) {
    box.min[axis] = Math.min(box.min[axis], positions[v * 3 + axis]);
    box.max[axis] = Math.max(box.max[axis], positions[v * 3 + axis]);
  }
}

function triangleArea(p: Float32Array, a: number, b: number, c: number): number {
  const [ux, uy, uz] = [0, 1, 2].map((axis) => p[b * 3 + axis] - p[a * 3 + axis]);
  const [vx, vy, vz] = [0, 1, 2].map((axis) => p[c * 3 + axis] - p[a * 3 + axis]);
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

/** Busca la pareja de cada pieza al otro lado del cuerpo (x cambia de signo). */
function findTwins(pieces: ModelPiece[], tolerance: number): void {
  pieces.forEach((piece, i) => {
    const near = (a: number, b: number) => Math.abs(a - b) < tolerance;
    const twin = pieces.findIndex(
      (other, j) =>
        j !== i &&
        near(other.min[0], -piece.max[0]) &&
        near(other.max[0], -piece.min[0]) &&
        [1, 2].every((axis) => near(other.min[axis], piece.min[axis]) && near(other.max[axis], piece.max[axis])) &&
        Math.abs(other.area - piece.area) < 0.1 * piece.area,
    );
    piece.twin = twin < 0 ? null : twin;
  });
}

function averageNormals(model: ItemModel, ids: Uint32Array[], total: number): Float32Array[] {
  const sums = new Float32Array(total * 3);
  model.meshes.forEach(({ normals }, m) => normals.forEach((value, i) => (sums[ids[m][Math.floor(i / 3)] * 3 + (i % 3)] += value)));
  for (let i = 0; i < sums.length; i += 3) {
    const length = Math.hypot(sums[i], sums[i + 1], sums[i + 2]);
    // Una lámina de dos caras no tiene un lado de fuera: ahí la suma da casi cero y se queda donde está.
    for (let axis = 0; axis < 3; axis++) sums[i + axis] = length < 0.1 ? 0 : sums[i + axis] / length;
  }
  return ids.map((list) => Float32Array.from({ length: list.length * 3 }, (_, i) => sums[list[Math.floor(i / 3)] * 3 + (i % 3)]));
}

function study(model: ItemModel): Anatomy {
  const { meshes } = model;
  const { ids, total } = weld(meshes.map(({ positions }) => positions));
  const roots = connect(ids, total, meshes.map(({ triangles }) => triangles));

  const found = new Map<number, ModelPiece>();
  const whole = emptyBox();
  meshes.forEach(({ positions, triangles }, m) => {
    for (let v = 0; v < ids[m].length; v++) {
      const root = roots[ids[m][v]];
      const piece = found.get(root) ?? { ...emptyBox(), area: 0, twin: null };
      found.set(root, piece);
      include(piece, positions, v);
      include(whole, positions, v);
    }
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = triangles.subarray(t, t + 3);
      found.get(roots[ids[m][a]])!.area += triangleArea(positions, a, b, c);
    }
  });

  // Los puntos sin ningún triángulo no son una pieza: van con la más grande.
  const sorted = [...found].filter(([, { area }]) => area > 0).sort(([, a], [, b]) => b.area - a.area);
  const order = new Map(sorted.map(([root], i) => [root, i]));
  const pieces = sorted.map(([, piece]) => piece);
  if (model.part) findTwins(pieces, 0.02 * Math.max(...[0, 1, 2].map((axis) => size(whole, axis))));
  const byLength = ([0, 1, 2] as Point).sort((a, b) => size(whole, b) - size(whole, a));
  return {
    pieces,
    pieceOf: ids.map((list) => Uint16Array.from(list, (id) => order.get(roots[id]) ?? 0)),
    facing: averageNormals(model, ids, total),
    ...whole,
    axes: model.part ? [1, 0, 2] : byLength,
  };
}

export function anatomyOf(model: ItemModel): Anatomy {
  let anatomy = known.get(model);
  if (!anatomy) {
    anatomy = study(model);
    known.set(model, anatomy);
  }
  return anatomy;
}
