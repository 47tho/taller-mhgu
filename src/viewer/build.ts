// Pasa un arma o una armadura a objetos de three.js.
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  EdgesGeometry,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import type { Picture } from '../formats/bytes.ts';
import type { ItemMesh, ItemModel } from '../game/item.ts';
import { anatomyOf } from '../skin/anatomy.ts';
import { bendModel, NO_SHAPE, trianglesOf, type Shape } from '../skin/shape.ts';

export interface BuiltItem {
  /** Un grupo por modelo, en el mismo orden que se recibieron. */
  parts: { model: ItemModel; group: Group }[];
  /** Las texturas de la tarjeta gráfica, por identificador. */
  textures: Map<string, DataTexture>;
  /** Tiñe las partes que tiñe el juego. `colorOf` dice el color de cada modelo. */
  tint(colorOf: (model: ItemModel) => string): void;
  /** Cambia la forma de cada modelo. `shapeOf` devuelve `undefined` si se queda como viene. */
  reshape(shapeOf: (model: ItemModel) => Shape | undefined): void;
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

/** La geometría lleva sus propias copias: al cambiar la forma se escriben encima, y el modelo del juego no se toca. */
function toGeometry(mesh: ItemMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions.slice(), 3));
  geometry.setAttribute('normal', new BufferAttribute(mesh.normals.slice(), 3));
  geometry.setAttribute('uv', new BufferAttribute(mesh.uvs, 2));
  geometry.setIndex(new BufferAttribute(mesh.triangles.slice(), 1));
  if (mesh.alphas) {
    const colors = new Float32Array(mesh.alphas.length * 4).fill(1);
    mesh.alphas.forEach((alpha, i) => (colors[i * 4 + 3] = alpha));
    geometry.setAttribute('color', new BufferAttribute(colors, 4));
  }
  return geometry;
}

function bendGeometries(geometries: BufferGeometry[], model: ItemModel, shape: Shape): void {
  bendModel(model, shape).forEach(({ positions, normals, triangles }, m) => {
    const geometry = geometries[m];
    const index = geometry.getIndex()!;
    for (const [attribute, values] of [
      [geometry.getAttribute('position') as BufferAttribute, positions],
      [geometry.getAttribute('normal') as BufferAttribute, normals],
      [index, triangles],
    ] as const) {
      attribute.copyArray(values);
      attribute.needsUpdate = true;
    }
    // Con piezas escondidas quedan menos triángulos que sitio.
    geometry.setDrawRange(0, triangles.length);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  });
}

/** El contorno de unas piezas, con rayas blancas sobre negro para que se vea sobre cualquier color. */
export function outline(model: ItemModel, shape: Shape, pieces: number[]): { object: Object3D; dispose(): void } {
  const group = new Group();
  const { min, max } = anatomyOf(model);
  const dash = Math.max(...max.map((value, axis) => value - min[axis])) / 70;
  const materials = [
    new LineBasicMaterial({ color: 0x000000 }),
    new LineDashedMaterial({ color: 0xffffff, dashSize: dash, gapSize: dash }),
  ];
  // Las escondidas también se marcan: así se sabe cuál es la que se puede recuperar.
  const bent = bendModel(model, { ...shape, hidden: NO_SHAPE.hidden });
  const geometries = bent.map(({ positions }, m) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(trianglesOf(model, m, (piece) => pieces.includes(piece)), 1));
    const edges = new EdgesGeometry(geometry, 30);
    geometry.dispose();
    materials.forEach((material, i) => {
      const lines = new LineSegments(edges, material);
      lines.computeLineDistances();
      lines.renderOrder = 10 + i;
      // Los clics pasan a través.
      lines.raycast = () => {};
      group.add(lines);
    });
    return edges;
  });
  return {
    object: group,
    dispose() {
      for (const item of [...geometries, ...materials]) item.dispose();
    },
  };
}

function toMaterial(mesh: ItemMesh, map: DataTexture): MeshLambertMaterial | MeshBasicMaterial {
  // Un poco por detrás de su sitio: así el contorno de la pieza elegida se dibuja limpio encima.
  const behind = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const common = { map, side: DoubleSide, vertexColors: mesh.alphas !== null, ...behind };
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
  const tinted: { model: ItemModel; material: MeshLambertMaterial | MeshBasicMaterial }[] = [];
  const geometries = new Map<ItemModel, BufferGeometry[]>();
  const bent = new Map<ItemModel, Shape>();
  const parts = models.map((model) => {
    const group = new Group();
    geometries.set(model, []);
    for (const mesh of model.meshes) {
      let texture = textures.get(mesh.texture.id);
      if (!texture) {
        texture = toTexture(mesh.texture.picture);
        textures.set(mesh.texture.id, texture);
      }
      const geometry = toGeometry(mesh);
      geometries.get(model)!.push(geometry);
      const material = toMaterial(mesh, texture);
      const object = new Mesh(geometry, material);
      object.renderOrder = DRAW_ORDER[mesh.blend];
      // Para saber, al hacer clic, qué hay debajo.
      object.userData = { mesh, model };
      group.add(object);
      disposables.push(geometry, material);
      if (mesh.tinted) tinted.push({ model, material });
    }
    return { model, group };
  });
  return {
    parts,
    textures,
    tint(colorOf) {
      // `color` multiplica la textura con luz lineal, que es justo lo que hace el juego.
      for (const { model, material } of tinted) material.color.set(colorOf(model));
    },
    reshape(shapeOf) {
      for (const [model, own] of geometries) {
        const shape = shapeOf(model) ?? NO_SHAPE;
        if (shape === (bent.get(model) ?? NO_SHAPE)) continue;
        bendGeometries(own, model, shape);
        bent.set(model, shape);
      }
    },
    dispose() {
      for (const item of [...disposables, ...textures.values()]) item.dispose();
    },
  };
}
