import { useEffect, useMemo, useState } from 'react';
import { ARMOR, PARTS, type CatalogItem, type Sex } from '../game/catalog.ts';
import { loadItem, type ItemModel, type ItemTexture, type LoadedItem } from '../game/item.ts';
import type { EditedItem, Edits } from '../skin/edits.ts';
import { findPalette } from '../skin/palette.ts';
import { messageOf, type Game } from './use-game.ts';

/** Una parte que se puede cambiar por separado: cada pieza de una armadura o cada textura de un arma. */
export interface Piece {
  id: string;
  name: string;
  textures: ItemTexture[];
}

/** Una parte a la que se le puede cambiar la forma: la espada, el escudo o cada pieza de una armadura. */
export interface ShapeTarget {
  id: string;
  name: string;
  /** Más de uno si es una armadura con versión para cada cuerpo. */
  models: ItemModel[];
}

export interface OpenedItem {
  item: CatalogItem;
  loaded: LoadedItem;
  /** Los modelos del juego, aunque se estén viendo los de Blender. */
  originals: ItemModel[];
  edited: EditedItem;
  pieces: Piece[];
  targets: ShapeTarget[];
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

/** Cómo se llaman los modelos de las armas: el principio de su nombre de archivo dice qué son. */
const WEAPON_PARTS: Record<string, string> = {
  two: 'Espada',
  one: 'Espada',
  sld: 'Escudo',
  ham: 'Martillo',
  lan: 'Lanza',
  hbg: 'Ballesta',
  lbg: 'Ballesta',
  ken: 'Espada',
  saya: 'Funda',
  axe: 'Hacha',
  gun: 'Lanza',
  bow: 'Arco',
  ya: 'Flecha',
  sou_l: 'Izquierda',
  sou_r: 'Derecha',
  hue: 'Cuerno',
  rod: 'Glaive',
  blade: 'Espada',
};

function findTargets(item: CatalogItem, models: ItemModel[]): ShapeTarget[] {
  if (item.category === ARMOR) {
    return PARTS.map(({ id, name }) => ({ id, name, models: models.filter(({ part }) => part === id) })).filter(
      ({ models: own }) => own.length > 0,
    );
  }
  return models.map((model, i) => {
    const file = model.id.slice(model.id.lastIndexOf('\\') + 1).replace(/\d+$/, '');
    const name = WEAPON_PARTS[file] ?? (file ? file[0].toUpperCase() + file.slice(1) : `Modelo ${i + 1}`);
    return { id: model.id, name, models: [model] };
  });
}

async function open(item: CatalogItem, game: Game): Promise<OpenedItem> {
  const loaded = await loadItem(item, game.openArc);
  if (!loaded.models.length) throw new Error(`«${item.title}» no tiene ningún modelo que se pueda enseñar.`);
  const palette = findPalette(loaded.models.flatMap((model) => model.meshes));
  const sexes = (['m', 'f'] as const).filter((sex) => loaded.models.some((model) => model.sex === sex));
  return {
    item,
    loaded,
    originals: loaded.models,
    edited: { id: item.id, title: item.title, category: item.category, palette },
    pieces: findPieces(item, loaded.textures),
    targets: findTargets(item, loaded.models),
    sexes,
  };
}

/** La misma pieza con los modelos cambiados en Blender en lugar de los del juego. */
export function withOwnModels(opened: OpenedItem, edits: Edits['models']): OpenedItem {
  if (!opened.originals.some(({ id }) => edits.has(id))) return opened;
  const swap = (models: ItemModel[]) => models.map((model) => edits.get(model.id)?.own ?? model);
  return {
    ...opened,
    loaded: { ...opened.loaded, models: swap(opened.originals) },
    targets: opened.targets.map((target) => ({ ...target, models: swap(target.models) })),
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
