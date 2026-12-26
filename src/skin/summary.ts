import { PARTS } from '../game/catalog.ts';
import type { ItemTexture } from '../game/item.ts';
import { NO_CHANGE, type ColorChange } from './color.ts';
import type { EditedItem, Edits } from './edits.ts';

export interface Summary {
  /** Los valores que enseñan los controles. */
  change: ColorChange;
  isChanged: boolean;
  /** No todas las texturas tienen los mismos cambios de color. */
  isMixed: boolean;
  /** Todas llevan un dibujo propio: la paleta del juego ya no les corresponde. */
  hasOnlyImages: boolean;
}

/** Resume los cambios de varias texturas para enseñarlos en un solo juego de controles. */
export function summarize(edits: Edits, textures: ItemTexture[]): Summary {
  const changes = textures.map((texture) => edits.textures.get(texture.id)?.change ?? NO_CHANGE);
  const first = changes.find((change) => change !== NO_CHANGE) ?? NO_CHANGE;
  const reference = JSON.stringify(first);
  return {
    change: first,
    isChanged: textures.some((texture) => edits.textures.has(texture.id)),
    isMixed: changes.some((change) => JSON.stringify(change) !== reference),
    hasOnlyImages: textures.length > 0 && textures.every((texture) => edits.textures.get(texture.id)?.image),
  };
}

/** Las armas y armaduras con cambios, sin repetir. */
export function editedItems({ textures, untinted, shapes, models }: Edits): EditedItem[] {
  const all = [...textures.values(), ...untinted.values(), ...shapes.values(), ...models.values()];
  return [...new Map(all.map(({ item }) => [item.id, item])).values()];
}

/** Las partes de una armadura que el juego ya no teñirá, por su nombre y en el orden del menú. */
export function untintedParts({ untinted }: Edits, itemId: string): string[] {
  const parts = new Set([...untinted.values()].filter(({ item }) => item.id === itemId).map(({ file }) => file.part));
  return PARTS.filter(({ id }) => parts.has(id)).map(({ name }) => name);
}

export const isRecolored = ({ textures, untinted }: Edits, itemId: string): boolean =>
  [...textures.values(), ...untinted.values()].some(({ item }) => item.id === itemId);

export const isRemodeled = ({ models }: Edits, itemId: string): boolean => [...models.values()].some(({ item }) => item.id === itemId);

export const isReshaped = (edits: Edits, itemId: string): boolean =>
  isRemodeled(edits, itemId) || [...edits.shapes.values()].some(({ item }) => item.id === itemId);
