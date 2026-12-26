// Los cambios de forma: estirar o engordar un modelo entero o una de sus piezas, y esconder piezas. La misma cuenta sirve
// para verlo en el visor y para escribirlo en el archivo del juego.
import { reshapeModel, type FileMesh, type NewShape } from '../formats/reshape.ts';
import type { ItemModel } from '../game/item.ts';
import { anatomyOf, connect, weld, type Anatomy } from './anatomy.ts';

/** Todo de -100 a 100, y 0 es como viene del juego. */
export interface Stretch {
  size: number;
  length: number;
  width: number;
  depth: number;
  volume: number;
}

export interface Shape {
  /** Lo que se hace con el modelo entero, además de lo de cada pieza. */
  whole: Stretch;
  pieces: ReadonlyMap<number, Stretch>;
  hidden: ReadonlySet<number>;
}

export const NO_STRETCH: Stretch = { size: 0, length: 0, width: 0, depth: 0, volume: 0 };
export const NO_SHAPE: Shape = { whole: NO_STRETCH, pieces: new Map(), hidden: new Set() };

export const isStill = (stretch: Stretch): boolean => Object.values(stretch).every((value) => value === 0);
export const isOriginal = ({ whole, pieces, hidden }: Shape): boolean => isStill(whole) && !pieces.size && !hidden.size;

/** Cuántas veces más grande: de la mitad (-100) al doble (100). */
export const factorOf = (value: number): number => 2 ** (value / 100);

type Triple = [number, number, number];

interface Step {
  factors: Triple;
  /** El punto que no se mueve. */
  anchor: Triple;
  /** Lo que se separa la superficie hacia fuera. */
  push: number;
  /** Los brazos y las piernas van por parejas: a lo ancho, cada lado se estira desde su propio centro, que está en ±sides. */
  sides: number;
}

/** Con el volumen a tope, la superficie sale esta parte de lo que mide el modelo. */
const MAX_PUSH = 0.04;
/** Y lo que entra como mucho, según lo fina que sea la pieza: más allá se daría la vuelta. */
const MAX_PULL = 0.35;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function toStep(stretch: Stretch, anatomy: Anatomy, box: { min: Triple; max: Triple }, anchor: Triple, sides: number): Step {
  const factors: Triple = [1, 1, 1];
  [stretch.length, stretch.width, stretch.depth].forEach((value, i) => {
    factors[anatomy.axes[i]] = factorOf(value) * factorOf(stretch.size);
  });
  const sizeOf = ({ min, max }: { min: Triple; max: Triple }) => max.map((value, axis) => value - min[axis]);
  const outward = MAX_PUSH * Math.max(...sizeOf(anatomy));
  const inward = Math.min(outward, MAX_PULL * Math.min(...sizeOf(box)));
  return { factors, anchor, push: (stretch.volume / 100) * (stretch.volume > 0 ? outward : inward), sides };
}

/** Lo que mide de media, a cada lado, un modelo que son dos mitades. */
function sidesOf(model: ItemModel): number {
  if (model.part !== 'arm' && model.part !== 'leg') return 0;
  let [sum, count] = [0, 0];
  for (const { positions } of model.meshes) {
    for (let i = 0; i < positions.length; i += 3) [sum, count] = [sum + Math.abs(positions[i]), count + 1];
  }
  return sum / count;
}

function applyStep({ factors, anchor, push, sides }: Step, point: Float32Array, facing: Float32Array, at: number): void {
  for (let axis = 0; axis < 3; axis++) {
    const value = point[at + axis];
    let from = anchor[axis];
    if (sides && axis === 0) {
      const t = clamp(value / sides, -1, 1);
      // Pasa con suavidad de un lado al otro, para no abrir una grieta en el centro.
      from = sides * (1.5 * t - 0.5 * t ** 3);
    }
    point[at + axis] = from + (value - from) * factors[axis] + facing[at + axis] * push;
  }
}

function turnNormal({ factors }: Step, normals: Float32Array, at: number): void {
  for (let axis = 0; axis < 3; axis++) normals[at + axis] /= factors[axis];
  const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]) || 1;
  for (let axis = 0; axis < 3; axis++) normals[at + axis] /= length;
}

/** Prepara los pasos por los que pasa cada pieza: primero el suyo y luego el del modelo entero. */
function planSteps(model: ItemModel, { whole, pieces }: Shape): (piece: number) => Step[] {
  const anatomy = anatomyOf(model);
  // Un arma se sujeta por el punto 0. Una armadura no tiene mango: se toma su centro.
  const center = anatomy.min.map((value, axis) => (model.part ? (value + anatomy.max[axis]) / 2 : 0)) as Triple;
  const all = anatomy.pieces.map((piece, i) => {
    const steps: Step[] = [];
    const own = pieces.get(i);
    // Cada pieza crece desde su lado más cercano al centro: la hoja, desde la guarda; un cuerno, desde el casco.
    const anchor = center.map((value, axis) => clamp(value, piece.min[axis], piece.max[axis])) as Triple;
    if (own) steps.push(toStep(own, anatomy, piece, anchor, 0));
    if (!isStill(whole)) steps.push(toStep(whole, anatomy, piece, center, sidesOf(model)));
    return steps;
  });
  return (piece) => all[piece];
}

function bend(steps: (piece: number) => Step[], source: Omit<NewShape, 'hidden'>, pieceOf: Uint16Array, facing: Float32Array): Omit<NewShape, 'hidden'> {
  const positions = source.positions.slice();
  const normals = source.normals?.slice() ?? null;
  pieceOf.forEach((piece, v) => {
    for (const step of steps(piece)) {
      applyStep(step, positions, facing, v * 3);
      if (normals) turnNormal(step, normals, v * 3);
    }
  });
  return { positions, normals };
}

export interface BentMesh {
  positions: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
}

/** Los triángulos de las piezas que cumplan la condición. */
export function trianglesOf(model: ItemModel, mesh: number, isWanted: (piece: number) => boolean): Uint32Array {
  const pieceOf = anatomyOf(model).pieceOf[mesh];
  const { triangles } = model.meshes[mesh];
  return triangles.filter((_, i) => isWanted(pieceOf[triangles[i - (i % 3)]]));
}

/** Cómo quedan las mallas de un modelo, para el visor. */
export function bendModel(model: ItemModel, shape: Shape): BentMesh[] {
  if (isOriginal(shape)) return model.meshes;
  const { pieceOf, facing } = anatomyOf(model);
  const steps = planSteps(model, shape);
  return model.meshes.map((mesh, m) => {
    const { positions, normals } = bend(steps, mesh, pieceOf[m], facing[m]);
    const triangles = shape.hidden.size ? trianglesOf(model, m, (piece) => !shape.hidden.has(piece)) : mesh.triangles;
    return { positions, normals: normals!, triangles };
  });
}

// --- El archivo del juego ----------------------------------------------------------------------------------------

/** Busca, para un punto cualquiera, el vértice visible que tiene más cerca. */
function nearestVertex(model: ItemModel): (positions: Float32Array, v: number) => { mesh: number; vertex: number } {
  const exact = new Map<string, { mesh: number; vertex: number }>();
  model.meshes.forEach(({ positions }, mesh) => {
    for (let vertex = 0; vertex * 3 < positions.length; vertex++) {
      exact.set(positions.subarray(vertex * 3, vertex * 3 + 3).join(), { mesh, vertex });
    }
  });
  return (from, v) => {
    const same = exact.get(from.subarray(v * 3, v * 3 + 3).join());
    if (same) return same;
    const best = { mesh: 0, vertex: 0 };
    let closest = Infinity;
    model.meshes.forEach(({ positions }, mesh) => {
      for (let i = 0; i < positions.length; i += 3) {
        const distance =
          (positions[i] - from[v * 3]) ** 2 + (positions[i + 1] - from[v * 3 + 1]) ** 2 + (positions[i + 2] - from[v * 3 + 2]) ** 2;
        if (distance < closest) [closest, best.mesh, best.vertex] = [distance, mesh, i / 3];
      }
    });
    return best;
  };
}

/** En las siluetas para la sombra, un grupo de triángulos se esconde solo si todo él es de piezas escondidas. */
function hideGroups(mesh: FileMesh, pieceOf: Uint16Array, hidden: ReadonlySet<number>): Uint8Array {
  const { ids, total } = weld([mesh.positions]);
  const roots = connect(ids, total, [mesh.triangles]);
  const visible = new Set<number>();
  pieceOf.forEach((piece, v) => !hidden.has(piece) && visible.add(roots[ids[0][v]]));
  return Uint8Array.from(pieceOf, (_, v) => (visible.has(roots[ids[0][v]]) ? 0 : 1));
}

/** Escribe la forma en el archivo del modelo. Las mallas que no se dibujan siguen a las que sí: si no, la sombra no cuadraría. */
export function writeShape(bytes: Uint8Array, model: ItemModel, shape: Shape): Uint8Array {
  const { pieceOf, facing } = anatomyOf(model);
  const steps = planSteps(model, shape);
  const nearest = nearestVertex(model);
  return reshapeModel(bytes, (mesh) => {
    const drawn = model.meshes.findIndex(({ index }) => index === mesh.index);
    if (drawn >= 0) {
      const hidden = Uint8Array.from(pieceOf[drawn], (piece) => Number(shape.hidden.has(piece)));
      return { ...bend(steps, mesh, pieceOf[drawn], facing[drawn]), hidden };
    }
    const count = mesh.positions.length / 3;
    const pieces = new Uint16Array(count);
    const directions = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
      const { mesh: m, vertex } = nearest(mesh.positions, v);
      pieces[v] = pieceOf[m][vertex];
      directions.set(facing[m].subarray(vertex * 3, vertex * 3 + 3), v * 3);
    }
    return { ...bend(steps, mesh, pieces, directions), hidden: hideGroups(mesh, pieces, shape.hidden) };
  });
}
