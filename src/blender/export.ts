// Saca los modelos del juego en un .glb que Blender abre tal cual: las piezas con sus texturas y su esqueleto.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { unpack } from '../formats/arc.ts';
import { readBones } from '../formats/bones.ts';
import type { Picture } from '../formats/bytes.ts';
import { GlbWriter } from '../formats/glb.ts';
import { openModel, readMeshData, type MeshData } from '../formats/model.ts';
import { encodePng } from '../formats/png.ts';
import type { ItemMesh, ItemModel } from '../game/item.ts';
import { bendModel, type Shape } from '../skin/shape.ts';
import { splitFaces } from './faces.ts';
import { boneName, fileNameOf, nameOf, skeletonName, TO_METERS } from './names.ts';

export interface BlenderPart {
  /** «Espada», «Cabeza»… */
  name: string;
  model: ItemModel;
  shape: Shape;
}

/** Con qué texturas y colores se está viendo cada cosa. */
export interface Look {
  pictures: ReadonlyMap<string, Picture>;
  tints: ReadonlyMap<string, string>;
}

/** glTF guarda los huesos de cuatro en cuatro. */
const GROUP = 4;

const pick = (values: Float32Array, size: number, vertices: number[]): Float32Array =>
  Float32Array.from({ length: vertices.length * size }, (_, i) => values[vertices[Math.floor(i / size)] * size + (i % size)]);

/** Blender quiere las normales de largo 1. Las que el juego deja a cero miran hacia arriba. */
function unitNormals(normals: Float32Array): Float32Array {
  return Float32Array.from(normals, (value, i) => {
    const at = i - (i % 3);
    const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]);
    return length ? value / length : Number(i % 3 === 1);
  });
}

function addMesh(glb: GlbWriter, name: string, mesh: MeshData, material: number, hasSkeleton: boolean): number {
  const { triangles, vertices } = splitFaces(mesh);
  const attributes: Record<string, number> = {
    POSITION: glb.addNumbers(pick(mesh.positions, 3, vertices).map((value) => value * TO_METERS), 'VEC3'),
    NORMAL: glb.addNumbers(unitNormals(pick(mesh.normals, 3, vertices)), 'VEC3'),
    TEXCOORD_0: glb.addNumbers(pick(mesh.uvs, 2, vertices), 'VEC2'),
  };
  if (hasSkeleton) {
    const { influences, joints, weights } = mesh.skin;
    for (let set = 0; set * GROUP < influences; set++) {
      const slots = Array.from({ length: vertices.length * GROUP }, (_, i) => {
        const slot = set * GROUP + (i % GROUP);
        return slot < influences ? vertices[Math.floor(i / GROUP)] * influences + slot : -1;
      });
      attributes[`JOINTS_${set}`] = glb.addNumbers(Uint8Array.from(slots, (at) => (at < 0 ? 0 : joints[at])), 'VEC4');
      attributes[`WEIGHTS_${set}`] = glb.addNumbers(Float32Array.from(slots, (at) => (at < 0 ? 0 : weights[at])), 'VEC4');
    }
  }
  const primitives = [{ attributes, indices: glb.addNumbers(triangles, 'SCALAR'), material }];
  return glb.json.meshes.push({ name, primitives }) - 1;
}

/** Los destellos suman luz: aquí se imitan con una imagen transparente donde es negra. */
function asGlow({ width, height, data }: Picture): Picture {
  const copy = data.slice();
  for (let i = 0; i < copy.length; i += 4) copy[i + 3] = Math.max(copy[i], copy[i + 1], copy[i + 2]);
  return { width, height, data: copy };
}

const toLinear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const linearColor = (hex: string): number[] => [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));

/** Añade los materiales según se necesitan. Las piezas que comparten textura comparten imagen. */
function materialMaker(glb: GlbWriter, { pictures, tints }: Look) {
  const textures = new Map<string, Promise<number>>();
  return async (name: string, model: ItemModel, { texture, blend, cutoff, tinted }: ItemMesh): Promise<number> => {
    const mode = blend === 'solid' ? 'OPAQUE' : blend === 'cutout' ? 'MASK' : 'BLEND';
    const key = `${texture.id}|${blend === 'add' ? 'GLOW' : mode === 'OPAQUE'}`;
    const picture = pictures.get(texture.id) ?? texture.picture;
    if (!textures.has(key)) {
      const png = encodePng(blend === 'add' ? asGlow(picture) : picture, mode !== 'OPAQUE');
      textures.set(key, png.then((bytes) => glb.addTexture(fileNameOf(texture), bytes)));
    }
    const tint = tinted ? tints.get(model.id) : undefined;
    return (
      glb.json.materials.push({
        name,
        doubleSided: true,
        alphaMode: mode,
        ...(mode === 'MASK' && { alphaCutoff: cutoff }),
        pbrMetallicRoughness: {
          baseColorTexture: { index: await textures.get(key)! },
          ...(tint && { baseColorFactor: [...linearColor(tint), 1] }),
          metallicFactor: 0,
          roughnessFactor: 0.8,
        },
      }) - 1
    );
  };
}

/** Añade los huesos y devuelve los que no cuelgan de ninguno, y el número del esqueleto. */
function addSkeleton(glb: GlbWriter, name: string, inverses: { parent: number | null; inverse: number[] }[]): { roots: number[]; skin: number } {
  const matrices = inverses.map(({ inverse }) => {
    const matrix = new Matrix4().fromArray(inverse);
    // Solo cambia de unidad lo que se mueve: el giro es el mismo.
    return matrix.setPosition(new Vector3().setFromMatrixPosition(matrix).multiplyScalar(TO_METERS));
  });
  const first = glb.json.nodes.length;
  const roots: number[] = [];
  inverses.forEach(({ parent }, i) => {
    const local = matrices[i].clone().invert();
    if (parent !== null) local.premultiply(matrices[parent]);
    const [translation, rotation, scale] = [new Vector3(), new Quaternion(), new Vector3()];
    local.decompose(translation, rotation, scale);
    const children = inverses.flatMap((bone, child) => (bone.parent === i ? [first + child] : []));
    glb.json.nodes.push({
      name: boneName(i),
      translation: translation.toArray(),
      rotation: rotation.normalize().toArray(),
      ...(children.length && { children }),
    });
    if (parent === null) roots.push(first + i);
  });
  const inverseBindMatrices = glb.addNumbers(Float32Array.from(matrices.flatMap((matrix) => matrix.toArray())), 'MAT4');
  const joints = inverses.map((_, i) => first + i);
  return { roots, skin: glb.json.skins.push({ name, joints, inverseBindMatrices }) - 1 };
}

/** Crea el .glb con las partes que se le den, cada una con sus piezas dentro. */
export async function toBlender(parts: BlenderPart[], look: Look): Promise<Uint8Array<ArrayBuffer>> {
  const glb = new GlbWriter();
  const addMaterial = materialMaker(glb, look);
  for (const { name, model, shape } of parts) {
    const file = openModel(unpack(model.entry));
    const bones = readBones(file);
    // Con un solo hueso no hay nada que doblar: van las piezas y ya está.
    const skeleton = bones.length > 1 ? addSkeleton(glb, skeletonName(name, model), bones) : null;
    const children = [...(skeleton?.roots ?? [])];
    const bent = bendModel(model, shape);
    for (const [m, mesh] of model.meshes.entries()) {
      if (!bent[m].triangles.length) continue;
      const label = nameOf(name, m + 1, model, mesh);
      const data = { ...readMeshData(file, file.records[mesh.index]), ...bent[m] };
      const index = addMesh(glb, label, data, await addMaterial(label, model, mesh), skeleton !== null);
      children.push(glb.json.nodes.push({ name: label, mesh: index, ...(skeleton && { skin: skeleton.skin }) }) - 1);
    }
    glb.json.scenes[0].nodes.push(glb.json.nodes.push({ name, children }) - 1);
  }
  return glb.finish();
}
