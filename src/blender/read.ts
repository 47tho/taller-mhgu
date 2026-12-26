// Lee un .glb guardado con Blender y devuelve sus piezas en las medidas del juego.
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { FormatError } from '../formats/bytes.ts';
import { openGlb, type GlbFile, type Node, type Primitive } from '../formats/glb.ts';
import type { MeshData } from '../formats/model.ts';
import type { Skin } from '../formats/vertex.ts';
import { readBoneName, readSkeletonName, readTag, TO_METERS, type Tag } from './names.ts';

export interface BlenderPiece {
  /** Cómo se llama el objeto en Blender. */
  object: string;
  /** A qué pieza del juego corresponde, o `null` si no lo dice. */
  tag: Tag | null;
  /** Los vértices sin hueso conocido tienen todos los pesos a 0. */
  mesh: MeshData;
  /** El modelo del que es su esqueleto, si tiene. */
  skeleton: string | null;
}

const TRIANGLES = 4;

const localMatrix = ({ matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1] }: Node): Matrix4 =>
  matrix
    ? new Matrix4().fromArray(matrix)
    : new Matrix4().compose(new Vector3().fromArray(translation), new Quaternion().fromArray(rotation), new Vector3().fromArray(scale));

/** Dónde está cada nodo de la escena, contando a sus padres. */
function placeNodes({ json }: GlbFile): Map<number, Matrix4> {
  const { nodes = [], scenes = [], scene = 0 } = json;
  const places = new Map<number, Matrix4>();
  const visit = (index: number, parent: Matrix4) => {
    const node = nodes[index];
    if (!node || places.has(index)) return;
    const place = parent.clone().multiply(localMatrix(node));
    places.set(index, place);
    for (const child of node.children ?? []) visit(child, place);
  };
  for (const root of scenes[scene]?.nodes ?? []) visit(root, new Matrix4());
  return places;
}

/** Sin normales en el archivo, cada vértice mira hacia donde miran de media sus caras. */
function computeNormals(positions: Float32Array, triangles: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < triangles.length; t += 3) {
    const face = triangles.subarray(t, t + 3);
    [a, b, c].forEach((corner, i) => corner.fromArray(positions, face[i] * 3));
    const normal = b.sub(a).cross(c.sub(a));
    for (const v of face) normal.toArray().forEach((value, axis) => (normals[v * 3 + axis] += value));
  }
  return normals;
}

/** Los pesos, con los huesos del juego. Los que no se reconocen no cuentan. */
function readWeights({ numbers }: GlbFile, { attributes }: Primitive, count: number, bones: (number | null)[]): Skin {
  const sets = bones.length ? [0, 1, 2, 3].filter((set) => `JOINTS_${set}` in attributes && `WEIGHTS_${set}` in attributes) : [];
  const influences = Math.max(1, sets.length * 4);
  const skin: Skin = { influences, joints: new Uint8Array(count * influences), weights: new Float32Array(count * influences) };
  sets.forEach((set, s) => {
    const joints = numbers(attributes[`JOINTS_${set}`]).values;
    const weights = numbers(attributes[`WEIGHTS_${set}`]).values;
    for (let i = 0; i < count * 4; i++) {
      const bone = bones[joints[i]];
      if (bone === null || bone === undefined) continue;
      const at = Math.floor(i / 4) * influences + s * 4 + (i % 4);
      skin.joints[at] = bone;
      skin.weights[at] = weights[i];
    }
  });
  return skin;
}

function readPrimitive(glb: GlbFile, primitive: Primitive, place: Matrix4, bones: (number | null)[]): MeshData {
  const { attributes, indices, material } = primitive;
  const source = glb.numbers(attributes.POSITION).values;
  const count = source.length / 3;
  const triangles =
    indices === undefined ? Uint32Array.from({ length: count }, (_, i) => i) : Uint32Array.from(glb.numbers(indices).values);
  if (triangles.some((v) => v >= count)) throw new FormatError('El archivo .glb está dañado. Vuelve a exportarlo desde Blender.');

  const point = new Vector3();
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    point.fromArray(source, v * 3).applyMatrix4(place).divideScalar(TO_METERS).toArray(positions, v * 3);
  }
  // Un objeto reflejado tiene las caras del revés.
  if (place.determinant() < 0) for (let t = 0; t < triangles.length; t += 3) triangles.subarray(t, t + 2).reverse();

  const turn = new Matrix3().getNormalMatrix(place);
  const normals = 'NORMAL' in attributes ? Float32Array.from(glb.numbers(attributes.NORMAL).values) : null;
  if (normals) for (let i = 0; i < normals.length; i += 3) point.fromArray(normals, i).applyMatrix3(turn).toArray(normals, i);
  const facing = normals ?? computeNormals(positions, triangles);
  for (let i = 0; i < facing.length; i += 3) point.fromArray(facing, i).normalize().toArray(facing, i);

  const map = glb.json.materials?.[material ?? -1]?.pbrMetallicRoughness?.baseColorTexture?.texCoord ?? 0;
  const uvs = `TEXCOORD_${map}` in attributes ? Float32Array.from(glb.numbers(attributes[`TEXCOORD_${map}`]).values) : new Float32Array(count * 2);
  return { positions, normals: facing, uvs, skin: readWeights(glb, primitive, count, bones), triangles };
}

export function readPieces(bytes: Uint8Array): BlenderPiece[] {
  const glb = openGlb(bytes);
  const { nodes = [], meshes = [], materials = [], skins = [] } = glb.json;
  const places = placeNodes(glb);
  const pieces: BlenderPiece[] = [];
  for (const [index, place] of places) {
    const node = nodes[index];
    const mesh = meshes[node.mesh ?? -1];
    if (!mesh) continue;
    const skin = skins[node.skin ?? -1];
    const bones = (skin?.joints ?? []).map((joint) => readBoneName(nodes[joint]?.name));
    let whole = place;
    const known = bones.findIndex((bone) => bone !== null);
    if (known >= 0 && skin.inverseBindMatrices !== undefined) {
      // La malla está donde la ponga su esqueleto. Da igual qué hueso se mire: Blender los exporta en su postura de reposo.
      const inverse = new Matrix4().fromArray(glb.numbers(skin.inverseBindMatrices).values, known * 16);
      whole = (places.get(skin.joints[known]) ?? new Matrix4()).clone().multiply(inverse);
    }
    const object = node.name ?? mesh.name ?? 'Sin nombre';
    for (const primitive of mesh.primitives) {
      if ((primitive.mode ?? TRIANGLES) !== TRIANGLES || !('POSITION' in primitive.attributes)) continue;
      const material = materials[primitive.material ?? -1]?.name;
      pieces.push({
        object,
        // Manda el material: al juntar objetos en Blender es lo que se conserva. Sin él, vale el nombre.
        tag: readTag(material) ?? (material === undefined ? (readTag(object) ?? readTag(mesh.name)) : null),
        mesh: readPrimitive(glb, primitive, whole, bones),
        skeleton: readSkeletonName(skin?.name),
      });
    }
  }
  return pieces;
}
