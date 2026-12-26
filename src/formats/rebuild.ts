// Vuelve a escribir un modelo con otras mallas. A diferencia de `reshape.ts`, aquí puede haber más o menos vértices y
// triángulos que antes. Todo lo demás se conserva: los huesos, los materiales y en qué pasadas se dibuja cada malla.
import { readBones } from './bones.ts';
import { measureReach, writeReach, type Reach } from './bounds.ts';
import { fitBox, toSteps, writeBox, type Box } from './box.ts';
import { FormatError, viewOf } from './bytes.ts';
import { withFollowers } from './followers.ts';
import { nearestIn } from './geometry.ts';
import {
  BONE_RECORD,
  MESH_RECORD,
  openModel,
  POSITION_STEPS,
  readMeshData,
  readPositions,
  readStrips,
  VISIBILITY_BOX,
  type MeshData,
  type MeshRecord,
  type ModelFile,
} from './model.ts';
import { RESTART, toStrips, toTriangles } from './strips.ts';
import { writeNormal, writeSkin, writeUv } from './vertex.ts';

/** Los índices son de 16 bits, y el último número marca el final de una tira. */
export const MAX_VERTICES = RESTART;
/** Bits de la ficha que dicen cuántos huesos mueven un vértice. */
const INFLUENCES = 0xf8;

/** Una malla, lista para escribir. */
interface Part {
  vertices: Uint8Array;
  strips: ArrayLike<number>;
  boxes: Uint8Array;
  /** Cuántos huesos mueven, como mucho, un vértice. Solo en las que cambian. */
  influences?: number;
}

/** Lleva los puntos a los pasos con los que se guardan: así, dos que estaban juntos lo siguen estando. */
function snap(mesh: MeshData, box: Box): MeshData {
  const positions = mesh.positions.map((value, i) => (toSteps(value, i % 3, box) * box.extent) / POSITION_STEPS + box.min[i % 3]);
  return { ...mesh, positions };
}

/** Una malla vacía se queda en un punto: el juego cuenta con que estén todas. */
function onlyPoint({ positions, normals, uvs, skin }: MeshData): MeshData {
  const { influences, joints, weights } = skin;
  return {
    positions: positions.slice(0, 3),
    normals: normals.slice(0, 3),
    uvs: uvs.slice(0, 2),
    skin: { influences, joints: joints.slice(0, influences), weights: weights.slice(0, influences) },
    triangles: new Uint32Array(),
  };
}

/** Las coordenadas de textura de más que repiten la primera. Las otras están a cero, y así se quedan. */
function findRepeatedUvs(view: DataView, { layout, verticesAt, stride, count }: MeshRecord): number[] {
  const [main, ...others] = layout!.uvs;
  return others.filter((other) => {
    for (let at = verticesAt; at < verticesAt + stride * count; at += stride) {
      if (view.getUint32(at + other, true) !== view.getUint32(at + main, true)) return false;
    }
    return true;
  });
}

/** Copia una malla tal cual, salvo las posiciones si la caja es otra. */
function keep(file: ModelFile, record: MeshRecord, box: Box, boxesAt: number): Part {
  const { verticesAt, stride, count, boxCount } = record;
  const vertices = file.bytes.slice(verticesAt, verticesAt + stride * count);
  if (box.max) {
    const view = viewOf(vertices);
    readPositions(file, record).forEach((value, i) => {
      view.setInt16(stride * Math.floor(i / 3) + 2 * (i % 3), toSteps(value, i % 3, box), true);
    });
  }
  return { vertices, strips: readStrips(file, record), boxes: file.bytes.slice(boxesAt, boxesAt + VISIBILITY_BOX * boxCount) };
}

/**
 * Prepara una malla nueva. Cada vértice empieza siendo una copia del que tenía más cerca en la malla del juego: así hereda
 * lo que no se puede cambiar desde fuera, como la opacidad de una estela.
 */
function encode(file: ModelFile, record: MeshRecord, mesh: MeshData, box: Box): Omit<Part, 'boxes'> {
  const { verticesAt, stride } = record;
  const layout = record.layout!;
  const uvsAt = layout.uvs.length ? [layout.uvs[0], ...findRepeatedUvs(file.view, record)] : [];
  const nearest = nearestIn([readPositions(file, record)]);
  const { positions, normals, uvs, skin } = mesh;

  const bytes: number[] = [];
  const known = new Map<string, number>();
  const vertex = new Uint8Array(stride);
  const view = viewOf(vertex);
  let influences = 0;
  const order = Uint32Array.from({ length: positions.length / 3 }, (_, v) => {
    const [x, y, z] = positions.subarray(v * 3, v * 3 + 3);
    const from = verticesAt + stride * nearest(x, y, z).vertex;
    vertex.set(file.bytes.subarray(from, from + stride));
    [x, y, z].forEach((value, axis) => view.setInt16(2 * axis, toSteps(value, axis, box), true));
    writeNormal(view, 0, layout, normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
    influences = Math.max(influences, writeSkin(view, 0, layout, skin, v));
    for (const at of uvsAt) writeUv(view, at, uvs[v * 2], uvs[v * 2 + 1]);
    // Los vértices que quedan iguales se guardan una sola vez.
    const key = String.fromCharCode(...vertex);
    const index = known.get(key) ?? known.size;
    if (index === known.size) {
      known.set(key, index);
      bytes.push(...vertex);
    }
    return index;
  });
  if (known.size > MAX_VERTICES) {
    throw new FormatError(`Una pieza tiene ${known.size} vértices, y al juego le caben ${MAX_VERTICES} en cada una.`);
  }
  const strips = toStrips(mesh.triangles.map((v) => order[v]));
  return { vertices: Uint8Array.from(bytes), strips: strips.length ? strips : [0, 0, 0], influences };
}

/** Junta la cabecera de antes con las mallas nuevas, y pone al día dónde empieza cada cosa y cuántas hay. */
function assemble(file: ModelFile, parts: Part[], box: Box): Uint8Array {
  const sum = (sizeOf: (part: Part) => number) => parts.reduce((total, part) => total + sizeOf(part), 0);
  const countOf = ({ vertices }: Part, i: number) => vertices.length / file.records[i].stride;
  const vertexBytes = sum(({ vertices }) => vertices.length);
  const indexCount = sum(({ strips }) => strips.length + 1);
  const boxBytes = sum(({ boxes }) => boxes.length);
  const verticesAt = file.boxesAt + boxBytes;
  const indicesAt = verticesAt + vertexBytes;
  const end = Math.ceil((indicesAt + 2 * indexCount) / 4) * 4;
  const out = new Uint8Array(end + 4);
  const view = viewOf(out);
  const write = (at: number, values: number[]) => values.forEach((value, n) => view.setUint32(at + 4 * n, value, true));

  out.set(file.bytes.subarray(0, file.boxesAt));
  writeBox(file, view, box);
  const vertexCount = parts.reduce((total, part, i) => total + countOf(part, i), 0);
  write(12, [vertexCount, indexCount, sum(({ strips }) => toTriangles(strips).length / 3), vertexBytes]);
  write(52, [verticesAt, indicesAt, end]);
  write(128, [boxBytes / VISIBILITY_BOX]);

  let [boxAt, vertexAt, index] = [file.boxesAt, 0, 0];
  parts.forEach((part, i) => {
    const { vertices, strips, boxes, influences = 0 } = part;
    const at = file.boxesAt - MESH_RECORD * (parts.length - i);
    const count = countOf(part, i);
    view.setUint16(at + 2, count, true);
    if (influences > 1) view.setUint16(at + 8, (view.getUint16(at + 8, true) & ~INFLUENCES) | (influences << 3), true);
    // Cada malla cuenta sus vértices desde cero.
    write(at + 12, [0, vertexAt]);
    write(at + 24, [index, strips.length]);
    out[at + 37] = boxes.length / VISIBILITY_BOX;
    view.setUint16(at + 40, 0, true);
    view.setUint16(at + 42, count - 1, true);

    out.set(boxes, boxAt);
    out.set(vertices, verticesAt + vertexAt);
    for (let n = 0; n < strips.length; n++) view.setUint16(indicesAt + 2 * (index + n), strips[n], true);
    view.setUint16(indicesAt + 2 * (index + strips.length), RESTART, true);
    boxAt += boxes.length;
    vertexAt += vertices.length;
    index += strips.length + 1;
  });
  return out;
}

/** Agranda la esfera que envuelve el modelo y las de los huesos para que quepa lo nuevo. */
function growSpheres({ bonesAt }: ModelFile, out: Uint8Array, meshes: MeshData[], reaches: Reach[]): void {
  const view = viewOf(out);
  const grow = (at: number, size: number) => view.setFloat32(at, Math.max(size, view.getFloat32(at, true)), true);
  const center = [64, 68, 72].map((at) => view.getFloat32(at, true));
  for (const { positions } of meshes) {
    let farthest = 0;
    for (let i = 0; i < positions.length; i += 3) {
      farthest = Math.max(farthest, Math.hypot(...center.map((value, axis) => positions[i + axis] - value)));
    }
    grow(76, farthest);
  }
  for (const { bone, farthest } of reaches) grow(bonesAt + BONE_RECORD * bone + 4, farthest);
}

/** Devuelve otro archivo con esas mallas en lugar de las que tenía. Van por su puesto en el archivo. */
export function rebuildModel(bytes: Uint8Array, changes: ReadonlyMap<number, MeshData>): Uint8Array {
  const file = openModel(bytes);
  const { records } = file;
  const kept = records.filter(({ index }) => !changes.has(index)).map((record) => readPositions(file, record));
  const box = fitBox(file, [...kept, ...[...changes.values()].map(({ positions }) => positions)]);
  const snapped = new Map([...changes].map(([index, mesh]) => [index, snap(mesh, box)]));
  const meshes = withFollowers(records, snapped, (record) => snap(readMeshData(file, record), box));

  const bones = readBones(file);
  const reaches: Reach[] = [];
  let boxesAt = file.boxesAt;
  const parts = records.map((record): Part => {
    const from = boxesAt;
    boxesAt += VISIBILITY_BOX * record.boxCount;
    const mesh = meshes.get(record.index);
    if (!mesh) return keep(file, record, box, from);
    const whole = mesh.triangles.length ? mesh : onlyPoint(readMeshData(file, record));
    const reach = measureReach(bones, whole);
    reaches.push(...reach);
    return { ...encode(file, record, whole, box), boxes: writeReach(reach) };
  });
  const out = assemble(file, parts, box);
  growSpheres(file, out, [...meshes.values()], reaches);
  return out;
}
