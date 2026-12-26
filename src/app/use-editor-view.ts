import { useCallback, useState } from 'react';
import type { Tone } from '../skin/palette.ts';
import type { OpenedItem } from './use-opened-item.ts';

/** Opción «Todo»: los cambios van a todas las piezas a la vez. */
export const WHOLE = 'whole';

export interface EditorView {
  /** Pieza que se está cambiando, o `WHOLE`. */
  scope: string;
  /** Color de la paleta elegido. */
  tone: number | null;
  /** Pigmento con el que se ve la armadura, o `null` si es el de fábrica. */
  pigment: string | null;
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

/** Qué se está cambiando de la pieza abierta. Al abrir otra se empieza de cero. */
export function useEditorView(opened: OpenedItem | null): [EditorView, (change: Partial<EditorView>) => void] {
  const [state, setState] = useState<{ opened: OpenedItem | null; view: EditorView }>({
    opened: null,
    view: { scope: WHOLE, tone: null, pigment: null },
  });
  let { view } = state;
  if (state.opened !== opened) {
    view = { scope: WHOLE, tone: opened ? liveliest(opened.edited.palette) : null, pigment: null };
    setState({ opened, view });
  }
  const update = useCallback(
    (change: Partial<EditorView>) => setState((current) => ({ ...current, view: { ...current.view, ...change } })),
    [],
  );
  return [view, update];
}
