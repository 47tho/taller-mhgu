// El visor 3D. Solo dibuja cuando algo cambia, para no gastar batería mientras nadie toca nada.
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Picture } from '../formats/bytes.ts';
import type { ItemMesh, ItemModel, ItemTexture } from '../game/item.ts';
import { NO_PIGMENT } from '../game/pigments.ts';
import { anatomyOf } from '../skin/anatomy.ts';
import { NO_SHAPE, type Shape } from '../skin/shape.ts';
import { buildItem, outline, replacePicture, type BuiltItem } from './build.ts';
import { arrangeWeapon, fitCamera, VIEW } from './pose.ts';

export type Kind = 'weapon' | 'armor';

/** Punto del modelo en el que se ha hecho clic. */
export interface Hit {
  model: ItemModel;
  /** Pieza suelta del modelo (ver `anatomy.ts`). */
  piece: number;
  texture: ItemTexture;
  /** Píxel de la textura, contado desde arriba a la izquierda. */
  x: number;
  y: number;
  /** Se está viendo teñido por el pigmento, y no con el color de su textura. */
  isTinted: boolean;
}

/** Las piezas sueltas que se están cambiando. */
export interface Selection {
  model: ItemModel;
  pieces: number[];
}

/** Luz de estudio. Las intensidades están escogidas para que un blanco de la textura se vea blanco. */
export function addLights(scene: Scene, camera: PerspectiveCamera): void {
  scene.add(new HemisphereLight(0xffffff, 0x9a9a9a, Math.PI * 0.62));
  // El foco va con la cámara: gires como gires, la cara que miras está iluminada.
  const key = new DirectionalLight(0xffffff, Math.PI * 0.62);
  key.position.set(-0.5, 0.8, 1);
  camera.add(key, key.target);
  scene.add(camera);
}

const KEY_TURN = Math.PI / 18;
const KEY_ZOOM = 0.88;
/** Si el puntero se mueve más que esto, no es un clic sino un giro. */
const CLICK_SLACK = 5;

export class Stage {
  /** Se llama al hacer clic en el modelo. */
  onPick: (hit: Hit) => void = () => {};

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 1, 5000);
  private readonly controls: OrbitControls;
  private readonly resizes: ResizeObserver;
  private built: BuiltItem | null = null;
  private kind: Kind = 'weapon';
  private shownId = '';
  private readonly shown = new Map<string, Picture>();
  private tints: ReadonlyMap<string, string> = new Map();
  private shapes: ReadonlyMap<string, Shape> = new Map();
  private selection: Selection | null = null;
  private marked: ReturnType<typeof outline> | null = null;
  private frame = 0;
  /** Píxeles que tapan el título y los botones, por arriba y por abajo. */
  private covered = { top: 0, bottom: 0 };
  /** La vista es la inicial: al cambiar el tamaño de la ventana se vuelve a encuadrar. */
  private untouched = true;
  private pressed: { x: number; y: number } | null = null;

  /** Lanza un error si el navegador no puede usar WebGL. */
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    addLights(this.scene, this.camera);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.addEventListener('change', this.invalidate);
    this.controls.addEventListener('start', () => (this.untouched = false));

    canvas.addEventListener('pointerdown', this.press);
    canvas.addEventListener('pointerup', this.release);
    canvas.addEventListener('keydown', this.keydown);
    this.resizes = new ResizeObserver(() => this.resize());
    this.resizes.observe(canvas);
  }

  /** Enseña otra arma o armadura. Si es la misma con otros modelos, la vista se queda como estaba. */
  show(models: ItemModel[], kind: Kind, id: string): void {
    const before = id === this.shownId ? (this.built?.parts ?? []) : [];
    this.clear();
    this.kind = kind;
    this.shownId = id;
    this.built = buildItem(models);
    this.built.parts.forEach(({ group }, i) => {
      if (before[i]) group.position.copy(before[i].group.position);
      if (before[i]) group.quaternion.copy(before[i].group.quaternion);
      this.scene.add(group);
    });
    if (before.length) this.invalidate();
    else this.resetView();
  }

  /** Enseña solo los modelos que cumplan la condición, sin mover la cámara. */
  filter(isVisible: (model: ItemModel) => boolean): void {
    for (const { model, group } of this.built?.parts ?? []) group.visible = isVisible(model);
    this.invalidate();
  }

  setPictures(pictures: ReadonlyMap<string, Picture>): void {
    for (const [id, picture] of pictures) {
      const texture = this.built?.textures.get(id);
      if (!texture || this.shown.get(id) === picture) continue;
      replacePicture(texture, picture);
      this.shown.set(id, picture);
    }
    this.invalidate();
  }

  /** El color con el que se tiñe cada modelo, por nombre. Los que no están se quedan con el de su textura. */
  setTints(tints: ReadonlyMap<string, string>): void {
    this.tints = tints;
    this.built?.tint((model) => this.tintOf(model));
    this.invalidate();
  }

  /** La forma de cada modelo, por nombre. Los que no están se ven como vienen del juego. */
  setShapes(shapes: ReadonlyMap<string, Shape>): void {
    this.shapes = shapes;
    this.built?.reshape((model) => shapes.get(model.id));
    this.mark();
  }

  /** Marca con un contorno las piezas que se están cambiando. */
  setSelection(selection: Selection | null): void {
    this.selection = selection;
    this.mark();
  }

  setBackground(color: string): void {
    this.scene.background = new Color(color);
    this.invalidate();
  }

  /** Reserva sitio para lo que hay encima del visor: el modelo se centra en el hueco que queda. */
  setCovered(top: number, bottom: number): void {
    if (this.covered.top === top && this.covered.bottom === bottom) return;
    this.covered = { top, bottom };
    this.resize();
  }

  resetView(): void {
    const objects = this.visibleObjects();
    if (!objects.length) return;
    const free = 1 - (this.covered.top + this.covered.bottom) / Math.max(1, this.canvas.clientHeight);
    const height = Math.max(0.3, free);
    if (this.kind === 'weapon') {
      for (const object of objects) object.position.set(0, 0, 0);
      for (const object of objects) object.quaternion.identity();
      arrangeWeapon(objects, this.camera.aspect / height);
    }
    const target = fitCamera(this.camera, objects, VIEW[this.kind], { height });
    const distance = this.camera.position.distanceTo(target);
    this.controls.target.copy(target);
    this.controls.minDistance = distance * 0.2;
    this.controls.maxDistance = distance * 2.5;
    this.controls.update();
    this.untouched = true;
    this.invalidate();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizes.disconnect();
    this.controls.dispose();
    this.canvas.removeEventListener('pointerdown', this.press);
    this.canvas.removeEventListener('pointerup', this.release);
    this.canvas.removeEventListener('keydown', this.keydown);
    this.clear();
    this.renderer.dispose();
  }

  private mark(): void {
    this.marked?.object.removeFromParent();
    this.marked?.dispose();
    this.marked = null;
    const part = this.built?.parts.find(({ model }) => model === this.selection?.model);
    if (part && this.selection) {
      this.marked = outline(part.model, this.shapes.get(part.model.id) ?? NO_SHAPE, this.selection.pieces);
      part.group.add(this.marked.object);
    }
    this.invalidate();
  }

  private visibleObjects(): Object3D[] {
    return (this.built?.parts ?? []).filter(({ group }) => group.visible).map(({ group }) => group);
  }

  private tintOf(model: ItemModel): string {
    return this.tints.get(model.id) ?? NO_PIGMENT;
  }

  private clear(): void {
    this.selection = null;
    this.mark();
    for (const { group } of this.built?.parts ?? []) this.scene.remove(group);
    this.built?.dispose();
    this.built = null;
    this.shown.clear();
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.setViewOffset(width, height, 0, (this.covered.bottom - this.covered.top) / 2, width, height);
    if (this.untouched) this.resetView();
    this.invalidate();
  }

  private readonly invalidate = (): void => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      // Mientras el giro se va frenando, `update` avisa de cada cambio y eso pide el siguiente dibujo.
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  };

  private readonly press = (event: PointerEvent): void => {
    this.pressed = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  };

  private readonly release = (event: PointerEvent): void => {
    if (!this.pressed) return;
    const moved = Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y);
    this.pressed = null;
    const hit = moved <= CLICK_SLACK ? this.hitAt(event.clientX, event.clientY) : null;
    if (hit) this.onPick(hit);
  };

  private hitAt(clientX: number, clientY: number): Hit | null {
    const area = this.canvas.getBoundingClientRect();
    const point = new Vector2(
      ((clientX - area.left) / area.width) * 2 - 1,
      1 - ((clientY - area.top) / area.height) * 2,
    );
    const ray = new Raycaster();
    ray.setFromCamera(point, this.camera);
    for (const { object, uv, face } of ray.intersectObjects(this.visibleObjects(), true)) {
      const { mesh, model } = object.userData as { mesh: ItemMesh; model: ItemModel };
      if (!uv || !face || mesh.blend === 'add') continue;
      const { width, height, data } = mesh.texture.picture;
      const x = Math.floor((uv.x - Math.floor(uv.x)) * width);
      const y = Math.floor((uv.y - Math.floor(uv.y)) * height);
      // En las piezas recortadas, un hueco no cuenta: se mira lo que hay detrás.
      const isHole = mesh.blend === 'cutout' && data[(y * width + x) * 4 + 3] / 255 < mesh.cutoff;
      if (isHole) continue;
      const piece = anatomyOf(model).pieceOf[model.meshes.indexOf(mesh)][face.a];
      return { model, piece, texture: mesh.texture, x, y, isTinted: mesh.tinted && this.tintOf(model) !== NO_PIGMENT };
    }
    return null;
  }

  private readonly keydown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { controls } = this;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => controls.rotateLeft(KEY_TURN),
      ArrowRight: () => controls.rotateLeft(-KEY_TURN),
      ArrowUp: () => controls.rotateUp(KEY_TURN),
      ArrowDown: () => controls.rotateUp(-KEY_TURN),
      '+': () => controls.dollyIn(KEY_ZOOM),
      '-': () => controls.dollyOut(KEY_ZOOM),
      Home: () => this.resetView(),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
    if (event.key !== 'Home') this.untouched = false;
    this.invalidate();
  };
}
