import { useCallback, useEffect, useReducer, useState } from 'react';
import { EMPTY_HISTORY, historyReducer, isEmpty, type EditAction, type Edits } from '../skin/edits.ts';

export interface Skin {
  edits: Edits;
  edit: (action: EditAction) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Hay cambios que todavía no se han descargado. Los del equipo de ejemplo no cuentan: no hay nada que perder. */
  hasUnsaved: boolean;
  markSaved: () => void;
  startOver: () => void;
}

/** En un campo de texto, Ctrl+Z debe deshacer lo que se escribe, no la skin. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement && ['text', 'search'].includes(target.type);

/** Los cambios que lleva hechos la persona, con deshacer y rehacer (Ctrl+Z y Ctrl+Y). */
export function useSkin(isDemo: boolean): Skin {
  const [history, dispatch] = useReducer(historyReducer, EMPTY_HISTORY);
  const [saved, setSaved] = useState<Edits | null>(null);
  const { present } = history;
  const hasUnsaved = !isDemo && !isEmpty(present) && present !== saved;

  const edit = useCallback((action: EditAction) => dispatch({ type: 'edit', action, time: performance.now() }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const startOver = useCallback(() => dispatch({ type: 'start-over' }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  useEffect(() => {
    if (!hasUnsaved) return;
    // El navegador pregunta si de verdad se quiere salir.
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [hasUnsaved]);

  return {
    edits: present,
    edit,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    hasUnsaved,
    markSaved: useCallback(() => setSaved(present), [present]),
    startOver,
  };
}
