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
  const changes = textures.map((texture) => edits.get(texture.id)?.change ?? NO_CHANGE);
  const first = changes.find((change) => change !== NO_CHANGE) ?? NO_CHANGE;
  const reference = JSON.stringify(first);
  return {
    change: first,
    isChanged: textures.some((texture) => edits.has(texture.id)),
    isMixed: changes.some((change) => JSON.stringify(change) !== reference),
    hasOnlyImages: textures.length > 0 && textures.every((texture) => edits.get(texture.id)?.image),
  };
}

/** Las armas y armaduras con cambios, en el orden en que se tocaron. */
export function editedItems(edits: Edits): { item: EditedItem; count: number }[] {
  const items = new Map<string, { item: EditedItem; count: number }>();
  for (const { item } of edits.values()) {
    const known = items.get(item.id);
    if (known) known.count++;
    else items.set(item.id, { item, count: 1 });
  }
  return [...items.values()];
}
