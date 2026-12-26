// El trabajo que lleva hecho la persona: qué texturas ha cambiado y cómo. Es un mapa que nunca se modifica (cada
// cambio crea otro), para que React sepa cuándo volver a pintar y para poder deshacer.
import type { Picture } from '../formats/bytes.ts';
import type { ItemTexture } from '../game/item.ts';
import { isNeutral, NO_CHANGE, toneFor, type ColorChange } from './color.ts';
import { fromHex } from './lab.ts';
import type { Tone } from './palette.ts';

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

/** Cambios por identificador de textura. Solo están las que se han tocado. */
export type Edits = ReadonlyMap<string, SkinEdit>;

export type EditAction =
  | { type: 'adjust'; item: EditedItem; textures: ItemTexture[]; values: Partial<Omit<ColorChange, 'tones'>> }
  /** `color` es el que se quiere ver, en `#rrggbb`; `null` devuelve el tono al color del juego. */
  | { type: 'tone'; item: EditedItem; textures: ItemTexture[]; tone: number; color: string | null }
  | { type: 'image'; item: EditedItem; texture: ItemTexture; image: OwnImage | null }
  | { type: 'reset'; textureIds: string[] }
  | { type: 'remove-item'; itemId: string };

function setTone(change: ColorChange, tone: number, color: string | null): ColorChange {
  const tones = { ...change.tones };
  if (color) tones[tone] = toneFor(fromHex(color), change);
  else delete tones[tone];
  return { ...change, tones };
}

export function applyAction(edits: Edits, action: EditAction): Edits {
  const next = new Map(edits);

  function update(item: EditedItem, texture: ItemTexture, change: (edit: SkinEdit) => Partial<SkinEdit>) {
    const current = edits.get(texture.id) ?? { item, texture, change: NO_CHANGE, image: null };
    const edit = { ...current, ...change(current) };
    if (isNeutral(edit.change) && !edit.image) next.delete(texture.id);
    else next.set(texture.id, edit);
  }

  switch (action.type) {
    case 'adjust':
      for (const texture of action.textures) {
        update(action.item, texture, ({ change }) => ({ change: { ...change, ...action.values } }));
      }
      return next;
    case 'tone':
      for (const texture of action.textures) {
        update(action.item, texture, ({ change }) => ({ change: setTone(change, action.tone, action.color) }));
      }
      return next;
    case 'image':
      // Los colores elegidos eran para el dibujo anterior: con otro dibujo se empieza de cero.
      update(action.item, action.texture, () => ({ image: action.image, change: NO_CHANGE }));
      return next;
    case 'reset':
      for (const id of action.textureIds) next.delete(id);
      return next;
    case 'remove-item':
      for (const [id, edit] of edits) if (edit.item.id === action.itemId) next.delete(id);
      return next;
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

export const EMPTY_HISTORY: History = { past: [], present: new Map(), future: [], last: { key: '', time: 0 } };

const MAX_STEPS = 100;
const SAME_MOVE_MS = 700;

/** Dos acciones seguidas con la misma clave son el mismo gesto. `null` si la acción siempre es un paso aparte. */
function gestureKey(action: EditAction): string | null {
  if (action.type === 'adjust') return `${Object.keys(action.values)}|${action.textures.map((texture) => texture.id)}`;
  if (action.type === 'tone') return action.color && `${action.tone}|${action.textures.map((texture) => texture.id)}`;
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
