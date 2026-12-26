import { useDeferredValue, useMemo } from 'react';
import type { Picture } from '../formats/bytes.ts';
import type { Sex } from '../game/catalog.ts';
import type { ItemTexture } from '../game/item.ts';
import { currentPicture, spotlight } from '../skin/bake.ts';
import type { Edits } from '../skin/edits.ts';
import type { Shape } from '../skin/shape.ts';
import type { Selection } from '../viewer/stage.ts';
import { selectionOf, type EditorView } from './use-editor-view.ts';
import type { OpenedItem } from './use-opened-item.ts';

/** Lo que tiene que enseñar el visor. */
export interface Preview {
  pictures: ReadonlyMap<string, Picture>;
  /** El color con el que el juego tiñe cada modelo, por nombre. */
  tints: ReadonlyMap<string, string>;
  /** La forma de los modelos cambiados, por nombre. */
  shapes: ReadonlyMap<string, Shape>;
  selection: Selection | null;
}

interface Options {
  opened: OpenedItem | null;
  edits: Edits;
  view: EditorView;
  sex: Sex | null;
  /** Texturas que se están viendo. */
  visible: ItemTexture[];
  pigment: string;
  isComparing: boolean;
  /** Color de la paleta que se enseña solo, con lo demás apagado. */
  spotlit: number | null;
}

export function usePreview({ opened, edits: latest, view, sex, visible, pigment, isComparing, spotlit }: Options): Preview {
  // Mover un control va por delante; el visor se pone al día en cuanto hay un hueco.
  const edits = useDeferredValue(latest);
  const { textures, untinted, shapes: reshaped, models } = edits;
  const pictures = useMemo(() => {
    const palette = opened?.edited.palette ?? [];
    const current = { textures, untinted, shapes: reshaped, models };
    return new Map<string, Picture>(
      visible.map((texture) => {
        if (isComparing) return [texture.id, texture.picture];
        if (spotlit === null || !palette[spotlit]) return [texture.id, currentPicture(current, texture)];
        return [texture.id, spotlight(current, texture, palette, spotlit)];
      }),
    );
  }, [opened, visible, textures, untinted, reshaped, models, isComparing, spotlit]);
  const tints = useMemo(() => {
    const files = (opened?.loaded.tinted ?? []).filter(({ id }) => isComparing || !untinted.has(id));
    return new Map(files.map(({ id }) => [id, pigment]));
  }, [opened, untinted, isComparing, pigment]);
  const shapes = useMemo(
    () => new Map(isComparing ? [] : [...reshaped].map(([id, { shape }]) => [id, shape])),
    [reshaped, isComparing],
  );
  const selection = useMemo(
    () => (opened && !isComparing && view.mode === 'shape' ? selectionOf(opened, view, sex) : null),
    [opened, view, sex, isComparing],
  );
  return { pictures, tints, shapes, selection };
}
