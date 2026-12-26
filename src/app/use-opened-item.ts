import { useEffect, useMemo, useState } from 'react';
import { ARMOR, PARTS, type CatalogItem, type Sex } from '../game/catalog.ts';
import { loadItem, type ItemTexture, type LoadedItem } from '../game/item.ts';
import type { EditedItem } from '../skin/edits.ts';
import { findPalette } from '../skin/palette.ts';
import { messageOf, type Game } from './use-game.ts';

/** Una parte que se puede cambiar por separado: cada pieza de una armadura o cada textura de un arma. */
export interface Piece {
  id: string;
  name: string;
  textures: ItemTexture[];
}

export interface OpenedItem {
  item: CatalogItem;
  loaded: LoadedItem;
  edited: EditedItem;
  pieces: Piece[];
  /** Vacío en las armas. */
  sexes: Sex[];
}

export interface OpenedItemState {
  opened: OpenedItem | null;
  isLoading: boolean;
  error: string | null;
}

function findPieces(item: CatalogItem, textures: ItemTexture[]): Piece[] {
  const editable = textures.filter((texture) => texture.editable);
  if (item.category !== ARMOR) {
    return editable.map((texture, i) => ({ id: texture.id, name: `Textura ${i + 1}`, textures: [texture] }));
  }
  return PARTS.map(({ id, name }) => ({ id, name, textures: editable.filter((texture) => texture.part === id) })).filter(
    ({ textures: own }) => own.length > 0,
  );
}

async function open(item: CatalogItem, game: Game): Promise<OpenedItem> {
  const loaded = await loadItem(item, game.openArc);
  if (!loaded.models.length) throw new Error(`«${item.title}» no tiene ningún modelo que se pueda enseñar.`);
  const palette = findPalette(loaded.models.flatMap((model) => model.meshes));
  const sexes = (['m', 'f'] as const).filter((sex) => loaded.models.some((model) => model.sex === sex));
  return {
    item,
    loaded,
    edited: { id: item.id, title: item.title, category: item.category, palette },
    pieces: findPieces(item, loaded.textures),
    sexes,
  };
}

/** Las últimas piezas abiertas se guardan: volver a una es inmediato. */
const KEEP = 12;

export function useOpenedItem(game: Game | null, id: string | null): OpenedItemState {
  const [result, setResult] = useState<{ item: CatalogItem; opened: OpenedItem | null; error: string | null } | null>(null);
  const item = useMemo(() => game?.catalog.find((candidate) => candidate.id === id) ?? null, [game, id]);
  // Al abrir otro juego se empieza con la memoria vacía.
  const cache = useMemo(() => ({ game, items: new Map<string, Promise<OpenedItem>>() }), [game]);

  useEffect(() => {
    if (!game || !item) return;
    let isCurrent = true;
    let opening = cache.items.get(item.id);
    if (!opening) {
      opening = open(item, game);
      cache.items.set(item.id, opening);
      opening.catch(() => cache.items.delete(item.id));
      if (cache.items.size > KEEP) cache.items.delete(cache.items.keys().next().value!);
    }
    opening.then(
      (opened) => isCurrent && setResult({ item, opened, error: null }),
      (failure) => isCurrent && setResult({ item, opened: null, error: messageOf(failure) }),
    );
    return () => {
      isCurrent = false;
    };
  }, [game, item, cache]);

  // Mientras llega la nueva se sigue viendo la anterior: así la pantalla no parpadea al recorrer la lista.
  const isLoading = item !== null && result?.item !== item;
  return { opened: result?.opened ?? null, isLoading, error: isLoading ? null : (result?.error ?? null) };
}
