// Pasa un arma o una armadura a objetos de three.js.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Material,
} from 'three';
import type { Picture } from '../formats/bytes.ts';
import type { ItemMesh, ItemModel } from '../game/item.ts';

export interface BuiltItem {
  /** Un grupo por modelo, en el mismo orden que se recibieron. */
  parts: { model: ItemModel; group: Group }[];
  /** Las texturas de la tarjeta gráfica, por identificador. */
  textures: Map<string, DataTexture>;
  /** Libera la memoria de la tarjeta gráfica: three.js no lo hace solo. */
  dispose(): void;
}

function toTexture({ width, height, data }: Picture): DataTexture {
  const texture = new DataTexture(data, width, height);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function replacePicture(texture: DataTexture, picture: Picture): void {
  texture.image = { data: picture.data, width: picture.width, height: picture.height };
  texture.needsUpdate = true;
}

function toGeometry(mesh: ItemMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new BufferAttribute(mesh.triangles, 1));
  if (mesh.alphas) {
    const colors = new Float32Array(mesh.alphas.length * 4).fill(1);
    mesh.alphas.forEach((alpha, i) => (colors[i * 4 + 3] = alpha));
    geometry.setAttribute('color', new BufferAttribute(colors, 4));
  }
  return geometry;
}

function toMaterial(mesh: ItemMesh, map: DataTexture): Material {
  const common = { map, side: DoubleSide, vertexColors: mesh.alphas !== null };
  switch (mesh.blend) {
    case 'solid':
      return new MeshLambertMaterial({ ...common, vertexColors: false });
    case 'cutout':
      return new MeshLambertMaterial({ ...common, alphaTest: Math.max(mesh.cutoff, 0.01) });
    case 'alpha':
      return new MeshLambertMaterial({ ...common, transparent: true, depthWrite: false });
    case 'add':
      // Los destellos dan luz propia: la del estudio no les afecta.
      return new MeshBasicMaterial({ ...common, transparent: true, depthWrite: false, blending: AdditiveBlending });
  }
}

/** Lo transparente se dibuja después de lo opaco, y los destellos al final. */
const DRAW_ORDER = { solid: 0, cutout: 0, alpha: 1, add: 2 };

export function buildItem(models: ItemModel[]): BuiltItem {
  const textures = new Map<string, DataTexture>();
  const disposables: { dispose(): void }[] = [];
  const parts = models.map((model) => {
    const group = new Group();
    for (const mesh of model.meshes) {
      let texture = textures.get(mesh.texture.id);
      if (!texture) {
        texture = toTexture(mesh.texture.picture);
        textures.set(mesh.texture.id, texture);
      }
      const geometry = toGeometry(mesh);
      const material = toMaterial(mesh, texture);
      const object = new Mesh(geometry, material);
      object.renderOrder = DRAW_ORDER[mesh.blend];
      // Para saber, al hacer clic, qué textura hay debajo.
      object.userData.mesh = mesh;
      group.add(object);
      disposables.push(geometry, material);
    }
    return { model, group };
  });
  return {
    parts,
    textures,
    dispose() {
      for (const item of [...disposables, ...textures.values()]) item.dispose();
    },
  };
}
