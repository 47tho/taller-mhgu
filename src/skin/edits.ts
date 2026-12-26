// El trabajo que lleva hecho la persona: qué texturas y qué modelos ha cambiado, cómo, y qué piezas no quiere que tiña el
// juego. Nunca se modifica (cada cambio crea otro), para que React sepa cuándo volver a pintar y para poder deshacer.
import type { Picture } from '../formats/bytes.ts';
import type { ItemEntry, ItemModel, ItemTexture } from '../game/item.ts';
import { anatomyOf } from './anatomy.ts';
import { isNeutral, NO_CHANGE, toneFor, type ColorChange } from './color.ts';
import { fromHex } from './lab.ts';
import type { Tone } from './palette.ts';
import { isOriginal, isStill, NO_SHAPE, NO_STRETCH, type Shape, type Stretch } from './shape.ts';

export interface OwnImage {
  fileName: string;
  /** Ya mezclada con la textura del juego y a su tamaño. */
  picture: Picture;
}

/** El arma o armadura a la que pertenece un cambio. */
export interface EditedItem {
  id: string;
  title: string;
  category: string;
  palette: Tone[];
}

export interface SkinEdit {
  item: EditedItem;
  texture: ItemTexture;
  change: ColorChange;
  image: OwnImage | null;
}

/** Una pieza de armadura que el juego ya no teñirá con el pigmento. */
export interface Untinted {
  item: EditedItem;
  /** Su archivo de materiales, que es donde está la orden de teñir. */
  file: ItemEntry;
}

export interface ShapeEdit {
  item: EditedItem;
  model: ItemModel;
  shape: Shape;
}

/** Un modelo cambiado en Blender. */
export interface ModelEdit {
  item: EditedItem;
  /** Como viene del juego. */
  model: ItemModel;
  /** El mismo, con las piezas de Blender dentro. */
  own: ItemModel;
  fileName: string;
}

/** Todo por identificador, y solo lo que se ha tocado. */
export interface Edits {
  textures: ReadonlyMap<string, SkinEdit>;
  untinted: ReadonlyMap<string, Untinted>;
  /** Las medidas se aplican encima del modelo de Blender, si lo hay. */
  shapes: ReadonlyMap<string, ShapeEdit>;
  models: ReadonlyMap<string, ModelEdit>;
}

export const NO_EDITS: Edits = { textures: new Map(), untinted: new Map(), shapes: new Map(), models: new Map() };

export const isEmpty = (edits: Edits): boolean => Object.values(edits).every((map) => !map.size);

export type EditAction =
  | { type: 'adjust'; item: EditedItem; textures: ItemTexture[]; values: Partial<Omit<ColorChange, 'tones'>> }
  /** `color` es el que se quiere ver, en `#rrggbb`; `null` devuelve el tono al color del juego. */
  | { type: 'tone'; item: EditedItem; textures: ItemTexture[]; tone: number; color: string | null }
  | { type: 'image'; item: EditedItem; texture: ItemTexture; image: OwnImage | null }
  | { type: 'tint'; item: EditedItem; files: ItemEntry[]; isTinted: boolean }
  /** `pieces` son las piezas sueltas que cambian, o `null` si es el modelo entero. */
  | { type: 'stretch'; item: EditedItem; models: ItemModel[]; pieces: number[] | null; values: Partial<Stretch> }
  | { type: 'hide'; item: EditedItem; models: ItemModel[]; pieces: number[] | null; isHidden: boolean }
  /** Quita los cambios de color. `ids` son de texturas y de archivos de materiales. */
  | { type: 'reset'; ids: string[] }
  | { type: 'reset-shape'; models: ItemModel[] }
  /** Pone modelos cambiados en Blender. Uno igual al del juego quita el que hubiera. */
  | { type: 'import-models'; item: EditedItem; models: { original: ItemModel; own: ItemModel }[]; fileName: string }
  | { type: 'remove-models'; models: ItemModel[] }
  | { type: 'remove-item'; itemId: string };

function setTone(change: ColorChange, tone: number, color: string | null): ColorChange {
  const tones = { ...change.tones };
  if (color) tones[tone] = toneFor(fromHex(color), change);
  else delete tones[tone];
  return { ...change, tones };
}

function stretchShape(shape: Shape, targets: number[] | null, values: Partial<Stretch>): Shape {
  if (!targets) return { ...shape, whole: { ...shape.whole, ...values } };
  const pieces = new Map(shape.pieces);
  for (const piece of targets) {
    const stretch = { ...NO_STRETCH, ...pieces.get(piece), ...values };
    if (isStill(stretch)) pieces.delete(piece);
    else pieces.set(piece, stretch);
  }
  return { ...shape, pieces };
}

function hidePieces(shape: Shape, targets: number[], isHidden: boolean): Shape {
  const hidden = new Set(shape.hidden);
  for (const piece of targets) {
    if (isHidden) hidden.add(piece);
    else hidden.delete(piece);
  }
  return { ...shape, hidden };
}

function without<T>(map: ReadonlyMap<string, T>, isGone: (id: string, value: T) => boolean): ReadonlyMap<string, T> {
  return new Map([...map].filter(([id, value]) => !isGone(id, value)));
}

export function applyAction(edits: Edits, action: EditAction): Edits {
  function update(textures: ItemTexture[], item: EditedItem, change: (edit: SkinEdit) => Partial<SkinEdit>): Edits {
    const next = new Map(edits.textures);
    for (const texture of textures) {
      const current = next.get(texture.id) ?? { item, texture, change: NO_CHANGE, image: null };
      const edit = { ...current, ...change(current) };
      if (isNeutral(edit.change) && !edit.image) next.delete(texture.id);
      else next.set(texture.id, edit);
    }
    return { ...edits, textures: next };
  }

  function reshape(models: ItemModel[], item: EditedItem, change: (shape: Shape, model: ItemModel) => Shape): Edits {
    const shapes = new Map(edits.shapes);
    for (const model of models) {
      const shape = change(shapes.get(model.id)?.shape ?? NO_SHAPE, model);
      if (isOriginal(shape)) shapes.delete(model.id);
      else shapes.set(model.id, { item, model, shape });
    }
    return { ...edits, shapes };
  }

  switch (action.type) {
    case 'adjust':
      return update(action.textures, action.item, ({ change }) => ({ change: { ...change, ...action.values } }));
    case 'tone':
      return update(action.textures, action.item, ({ change }) => ({ change: setTone(change, action.tone, action.color) }));
    case 'image':
      // Los colores elegidos eran para el dibujo anterior: con otro dibujo se empieza de cero.
      return update([action.texture], action.item, () => ({ image: action.image, change: NO_CHANGE }));
    case 'tint': {
      const untinted = new Map(edits.untinted);
      for (const file of action.files) {
        if (action.isTinted) untinted.delete(file.id);
        else untinted.set(file.id, { item: action.item, file });
      }
      return { ...edits, untinted };
    }
    case 'stretch':
      return reshape(action.models, action.item, (shape) => stretchShape(shape, action.pieces, action.values));
    case 'hide':
      return reshape(action.models, action.item, (shape, model) =>
        hidePieces(shape, action.pieces ?? [...anatomyOf(model).pieces.keys()], action.isHidden),
      );
    case 'reset-shape':
      return { ...edits, shapes: without(edits.shapes, (id) => action.models.some((model) => model.id === id)) };
    case 'import-models': {
      const models = new Map(edits.models);
      for (const { original, own } of action.models) {
        if (own === original) models.delete(original.id);
        else models.set(original.id, { item: action.item, model: original, own, fileName: action.fileName });
      }
      // El archivo ya trae puestas las medidas que se veían al descargarlo.
      return { ...edits, models, shapes: without(edits.shapes, (id) => action.models.some(({ original }) => original.id === id)) };
    }
    case 'remove-models': {
      const isGone = (id: string) => action.models.some((model) => model.id === id);
      return { ...edits, models: without(edits.models, isGone), shapes: without(edits.shapes, isGone) };
    }
    case 'reset': {
      const isGone = (id: string) => action.ids.includes(id);
      return { ...edits, textures: without(edits.textures, isGone), untinted: without(edits.untinted, isGone) };
    }
    case 'remove-item': {
      const isGone = (_: string, { item }: { item: EditedItem }) => item.id === action.itemId;
      return {
        textures: without(edits.textures, isGone),
        untinted: without(edits.untinted, isGone),
        shapes: without(edits.shapes, isGone),
        models: without(edits.models, isGone),
      };
    }
  }
}

// --- Deshacer y rehacer ------------------------------------------------------------------------------------------

export interface History {
  past: Edits[];
  present: Edits;
  future: Edits[];
  /** El último cambio, para juntar en un solo paso todo lo que se mueve un control. */
  last: { key: string; time: number };
}

export type HistoryAction =
  | { type: 'edit'; action: EditAction; time: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'start-over' };

export const EMPTY_HISTORY: History = { past: [], present: NO_EDITS, future: [], last: { key: '', time: 0 } };

const MAX_STEPS = 100;
const SAME_MOVE_MS = 700;

/** Dos acciones seguidas con la misma clave son el mismo gesto. `null` si la acción siempre es un paso aparte. */
function gestureKey(action: EditAction): string | null {
  if (action.type === 'adjust') return `${Object.keys(action.values)}|${action.textures.map((texture) => texture.id)}`;
  if (action.type === 'tone') return action.color && `${action.tone}|${action.textures.map((texture) => texture.id)}`;
  if (action.type === 'stretch') return [Object.keys(action.values), action.pieces, ...action.models.map(({ id }) => id)].join('|');
  return null;
}

export function historyReducer(history: History, action: HistoryAction): History {
  const { past, present, future, last } = history;
  switch (action.type) {
    case 'edit': {
      const key = gestureKey(action.action);
      const sameGesture = key !== null && key === last.key && action.time - last.time < SAME_MOVE_MS;
      return {
        past: sameGesture ? past : [...past, present].slice(-MAX_STEPS),
        present: applyAction(present, action.action),
        future: [],
        last: { key: key ?? '', time: action.time },
      };
    }
    case 'undo':
      if (!past.length) return history;
      return { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future], last: EMPTY_HISTORY.last };
    case 'redo':
      if (!future.length) return history;
      return { past: [...past, present], present: future[0], future: future.slice(1), last: EMPTY_HISTORY.last };
    case 'start-over':
      return EMPTY_HISTORY;
  }
}
