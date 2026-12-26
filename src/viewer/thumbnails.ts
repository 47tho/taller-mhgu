// Miniaturas de la biblioteca. Se dibujan de una en una, solo las que están a la vista, y se guardan para no repetir.
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { ARMOR, type CatalogItem } from '../game/catalog.ts';
import { loadItem, type ItemModel, type OpenArc } from '../game/item.ts';
import { factoryPigment } from '../game/pigments.ts';
import { buildItem } from './build.ts';
import { arrangeWeapon, fitCamera, VIEW } from './pose.ts';
import { addLights } from './stage.ts';

/** El doble de lo que ocupan en pantalla, para que se vean nítidas. */
const WIDTH = 168;
const HEIGHT = 112;

/** Espera a que el navegador no tenga nada más urgente: las miniaturas no deben frenar el desplazamiento ni el visor. */
const whenIdle = (): Promise<void> =>
  new Promise((resolve) => {
    if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 400 });
    else setTimeout(resolve, 30);
  });

interface Request {
  item: CatalogItem;
  onReady: (url: string) => void;
}

export class ThumbnailMaker {
  private readonly openArc: OpenArc;
  private readonly urls = new Map<string, string>();
  private readonly waiting = new Map<string, Request>();
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(24, WIDTH / HEIGHT, 1, 5000);
  private renderer: WebGLRenderer | null = null;
  private isBusy = false;
  private isClosed = false;

  constructor(openArc: OpenArc) {
    this.openArc = openArc;
    addLights(this.scene, this.camera);
  }

  /** La miniatura, si ya está hecha. */
  get(id: string): string | null {
    return this.urls.get(id) ?? null;
  }

  /** Pide una miniatura. Devuelve la función que retira el pedido, para cuando la fila deja de verse. */
  request(item: CatalogItem, onReady: (url: string) => void): () => void {
    const request = { item, onReady };
    this.waiting.set(item.id, request);
    void this.work();
    return () => {
      if (this.waiting.get(item.id) === request) this.waiting.delete(item.id);
    };
  }

  close(): void {
    this.isClosed = true;
    this.waiting.clear();
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
  }

  private async work(): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    await whenIdle();
    while (this.waiting.size && !this.isClosed) {
      const [id, { item, onReady }] = this.waiting.entries().next().value!;
      this.waiting.delete(id);
      try {
        const url = this.urls.get(id) ?? (await this.draw(item));
        if (url && !this.isClosed) {
          this.urls.set(id, url);
          onReady(url);
        }
      } catch {
        // Una pieza que no se puede dibujar se queda sin miniatura; al abrirla se explica el motivo.
      }
      await whenIdle();
    }
    this.isBusy = false;
  }

  private async draw(item: CatalogItem): Promise<string | null> {
    const models = await this.loadModels(item);
    if (!models.length || this.isClosed) return null;
    this.renderer ??= this.createRenderer();
    const built = buildItem(models);
    built.tint(({ sex }) => factoryPigment(item, sex));
    const groups = built.parts.map(({ group }) => group);
    this.scene.add(...groups);
    if (item.category === ARMOR) {
      // Con la cabeza y el pecho se reconoce mejor que con el cuerpo entero.
      const top = built.parts.filter(({ model }) => model.part === 'helm' || model.part === 'body').map(({ group }) => group);
      fitCamera(this.camera, top.length ? top : groups, VIEW.armor, { margin: top.length ? 0.78 : 1.05 });
    } else {
      arrangeWeapon(groups, WIDTH / HEIGHT);
      fitCamera(this.camera, groups, VIEW.weapon, { margin: 1.08 });
    }
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(...groups);
    built.dispose();
    const canvas = this.renderer.domElement;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
    return blob && URL.createObjectURL(blob);
  }

  private async loadModels(item: CatalogItem): Promise<ItemModel[]> {
    const male = await loadItem(item, this.openArc, (file) => file.sex !== 'f');
    if (male.models.length) return male.models;
    return (await loadItem(item, this.openArc, (file) => file.sex === 'f')).models;
  }

  private createRenderer(): WebGLRenderer {
    // Con fondo transparente: el color de detrás lo pone la hoja de estilos.
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(WIDTH, HEIGHT, false);
    return renderer;
  }
}
