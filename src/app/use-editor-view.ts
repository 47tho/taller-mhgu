import { useCallback, useState } from 'react';
import type { Sex } from '../game/catalog.ts';
import { anatomyOf } from '../skin/anatomy.ts';
import type { Tone } from '../skin/palette.ts';
import type { Selection } from '../viewer/stage.ts';
import type { OpenedItem } from './use-opened-item.ts';

/** Opción «Todo»: los cambios van a todas las piezas a la vez. */
export const WHOLE = 'whole';

export type EditorMode = 'color' | 'shape';

export interface EditorView {
  mode: EditorMode;
  /** Pieza que se está cambiando, o `WHOLE`. */
  scope: string;
  /** Color de la paleta elegido. */
  tone: number | null;
  /** Pigmento con el que se ve la armadura, o `null` si es el de fábrica. */
  pigment: string | null;
  /** Al cambiar la forma: la parte elegida (ver `ShapeTarget`), o `null` si es la primera. */
  target: string | null;
  /** Al cambiar la forma: la pieza suelta elegida, o `null` si es la parte entera. */
  piece: { model: string; index: number } | null;
  /** La pieza igual del otro lado del cuerpo cambia a la vez. */
  withTwin: boolean;
}

const START: EditorView = { mode: 'color', scope: WHOLE, tone: null, pigment: null, target: null, piece: null, withTwin: true };

/** Las piezas sueltas que se están cambiando, si son del cuerpo que se ve. */
export function selectionOf(opened: OpenedItem, { piece, withTwin }: EditorView, sex: Sex | null): Selection | null {
  const model = piece && opened.loaded.models.find(({ id }) => id === piece.model);
  if (!model || model.sex !== sex) return null;
  // Al deshacer un cambio de Blender, el modelo puede tener menos piezas.
  const found = anatomyOf(model).pieces[piece.index];
  if (!found) return null;
  return { model, pieces: withTwin && found.twin !== null ? [piece.index, found.twin] : [piece.index] };
}

/** El color más vivo de la pieza: es el que más apetece cambiar primero, y se nota en cuanto se toca. */
function liveliest(palette: Tone[]): number | null {
  let best: number | null = null;
  let score = -1;
  palette.forEach(({ color: [, a, b], share }, i) => {
    const value = Math.hypot(a, b) * Math.sqrt(share);
    if (value > score) [best, score] = [i, value];
  });
  return best;
}

/** Qué se está cambiando de la pieza abierta. Al abrir otra se empieza de cero, pero se sigue en «Color» o en «Forma». */
export function useEditorView(opened: OpenedItem | null): [EditorView, (change: Partial<EditorView>) => void] {
  const [state, setState] = useState<{ opened: OpenedItem | null; view: EditorView }>({
    opened: null,
    view: START,
  });
  let { view } = state;
  if (state.opened !== opened) {
    view = { ...START, mode: view.mode, tone: opened ? liveliest(opened.edited.palette) : null };
    setState({ opened, view });
  }
  const update = useCallback(
    (change: Partial<EditorView>) => setState((current) => ({ ...current, view: { ...current.view, ...change } })),
    [],
  );
  return [view, update];
}
