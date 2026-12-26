// Vuelve a meter en el juego los modelos cambiados en Blender.
import { repack, unpack } from '../formats/arc.ts';
import { FormatError } from '../formats/bytes.ts';
import { EMPTY_MESH, mergeMeshes } from '../formats/followers.ts';
import { nearestIn } from '../formats/geometry.ts';
import { openModel, POSITION_STEPS, readMeshData, readModel, type MeshData, type ModelFile } from '../formats/model.ts';
import { rebuildModel } from '../formats/rebuild.ts';
import type { ItemModel } from '../game/item.ts';
import { bendModel, type Shape } from '../skin/shape.ts';
import { isSameMesh } from './compare.ts';
import { fileNameOf } from './names.ts';
import { readPieces, type BlenderPiece } from './read.ts';

/** Un modelo de la pieza abierta: como viene del juego y como se está viendo. */
export interface CurrentModel {
  original: ItemModel;
  current: ItemModel;
  shape: Shape;
}

export interface OwnModel {
  original: ItemModel;
  /** El mismo archivo con las piezas de Blender dentro, o el propio original si vuelve a ser como el del juego. */
  own: ItemModel;
}

export interface FromBlender {
  changed: OwnModel[];
  /** Los que venían en el archivo sin ningún cambio. */
  same: ItemModel[];
  /** Objetos que se han quedado fuera porque no se sabe a qué pieza pertenecen. */
  ignored: string[];
}

/** Lo que no traía huesos se mueve con lo que tiene más cerca. */
function fillWeights(mesh: MeshData, sources: MeshData[], boneCount: number): MeshData {
  const { influences, joints, weights } = mesh.skin;
  const width = Math.max(influences, ...sources.map(({ skin }) => skin.influences));
  const count = mesh.positions.length / 3;
  const skin = { influences: width, joints: new Uint8Array(count * width), weights: new Float32Array(count * width) };
  const nearest = nearestIn(sources.map(({ positions }) => positions));
  for (let v = 0; v < count; v++) {
    const own = Array.from({ length: influences }, (_, i) => v * influences + i).filter((at) => weights[at] > 0 && joints[at] < boneCount);
    let from = { joints, weights };
    let slots = own;
    if (own.reduce((sum, at) => sum + weights[at], 0) < 0.01) {
      const [x, y, z] = mesh.positions.subarray(v * 3, v * 3 + 3);
      const { mesh: m, vertex } = nearest(x, y, z);
      from = sources[m].skin;
      slots = Array.from({ length: sources[m].skin.influences }, (_, i) => vertex * sources[m].skin.influences + i);
    }
    slots.forEach((at, i) => {
      skin.joints[v * width + i] = from.joints[at];
      skin.weights[v * width + i] = from.weights[at];
    });
  }
  return { ...mesh, skin };
}

/** Las piezas que no son como las del juego, o `null` si el modelo es el que ya se está viendo. */
function findChanges(file: ModelFile, { original, current, shape }: CurrentModel, pieces: BlenderPiece[]): Map<number, MeshData> | null {
  const slack = file.extent / POSITION_STEPS;
  const sources = original.meshes.map(({ index }) => readMeshData(file, file.records[index]));
  const shown = openModel(unpack(current.entry));
  const bent = bendModel(current, shape);
  const changes = new Map<number, MeshData>();
  let isDifferent = false;
  original.meshes.forEach(({ index }, m) => {
    const own = pieces.filter(({ tag }) => tag!.index === index);
    const next = own.length ? mergeMeshes(own.map(({ mesh }) => mesh)) : EMPTY_MESH;
    if (!isSameMesh(sources[m], next, slack)) {
      changes.set(index, next.triangles.length ? fillWeights(next, sources, file.boneCount) : next);
    }
    // Si está como se veía en el taller, quien lo cambió fue el taller y no Blender.
    const now = current.meshes.findIndex((mesh) => mesh.index === index);
    const seen = now < 0 ? EMPTY_MESH : { ...readMeshData(shown, shown.records[index]), ...bent[now] };
    if (!isSameMesh(seen, next, slack)) isDifferent = true;
  });
  return isDifferent ? changes : null;
}

function rebuild(original: ItemModel, bytes: Uint8Array, changes: Map<number, MeshData>): ItemModel {
  const next = rebuildModel(bytes, changes);
  const byIndex = new Map(readModel(next).meshes.map((mesh) => [mesh.index, mesh]));
  return {
    ...original,
    entry: { ...original.entry, ...repack(original.entry, next) },
    meshes: original.meshes.map((mesh) => ({ ...mesh, ...byIndex.get(mesh.index) })),
  };
}

export function fromBlender(bytes: Uint8Array, models: CurrentModel[]): FromBlender {
  const pieces = readPieces(bytes);
  const result: FromBlender = { changed: [], same: [], ignored: [] };
  const isKnown = ({ tag }: BlenderPiece) =>
    models.some(({ original }) => fileNameOf(original) === tag?.file && original.meshes.some(({ index }) => index === tag.index));
  if (!pieces.some(isKnown)) {
    const other = pieces.find(({ tag }) => tag)?.tag;
    throw new FormatError(
      other
        ? `Este archivo es de otra pieza o del otro cuerpo («${other.file}»). Elígelo antes de ponerlo.`
        : 'En este archivo no hay ninguna pieza del taller. Descarga primero el modelo y trabaja sobre él.',
    );
  }
  result.ignored = [...new Set(pieces.filter((piece) => !isKnown(piece)).map(({ object }) => object))];

  for (const model of models) {
    const { original } = model;
    const name = fileNameOf(original);
    const own = pieces.filter((piece) => isKnown(piece) && piece.tag!.file === name);
    // Si no viene ninguna de sus piezas, es que no se exportó: no es que se quiera borrar.
    if (!own.length) continue;
    // Los huesos se llaman por su número, y el mismo número es otro hueso en otro modelo.
    const usable = own.map((piece) =>
      piece.skeleton === null || piece.skeleton === name
        ? piece
        : { ...piece, mesh: { ...piece.mesh, skin: { ...piece.mesh.skin, weights: piece.mesh.skin.weights.map(() => 0) } } },
    );
    const source = unpack(original.entry);
    const changes = findChanges(openModel(source), model, usable);
    if (changes) result.changed.push({ original, own: changes.size ? rebuild(original, source, changes) : original });
    else result.same.push(original);
  }
  return result;
}
