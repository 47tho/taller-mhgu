import type { Skin } from '../app/use-skin.ts';
import { editedItems } from '../skin/summary.ts';
import './ModBar.css';

interface Props {
  skin: Skin;
  onOpen: () => void;
}

/** Siempre a la vista bajo los controles: deshacer, rehacer y crear el mod. */
export function ModBar({ skin, onOpen }: Props) {
  const total = editedItems(skin.edits).length;
  return (
    <footer className="mod-bar">
      <p>{total === 0 ? 'Sin cambios todavía' : total === 1 ? '1 pieza cambiada' : `${total} piezas cambiadas`}</p>
      <button type="button" className="button" disabled={!skin.canUndo} title="Ctrl+Z" onClick={skin.undo}>
        Deshacer
      </button>
      <button type="button" className="button" disabled={!skin.canRedo} title="Ctrl+Y" onClick={skin.redo}>
        Rehacer
      </button>
      <button type="button" className="button button--primary" disabled={!total} onClick={onOpen}>
        Crear el mod
      </button>
    </footer>
  );
}
