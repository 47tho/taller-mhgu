import type { EditorView } from '../app/use-editor-view.ts';
import type { ShapeTarget } from '../app/use-opened-item.ts';
import type { Sex } from '../game/catalog.ts';
import { anatomyOf } from '../skin/anatomy.ts';
import type { Selection } from '../viewer/stage.ts';
import './PiecePicker.css';

interface Props {
  target: ShapeTarget;
  selection: Selection | null;
  withTwin: boolean;
  sex: Sex | null;
  /** Las piezas ocultas de un modelo. */
  hiddenPieces: (modelId: string) => ReadonlySet<number>;
  onView: (change: Partial<EditorView>) => void;
}

/** Elegir una pieza suelta sin tener que acertarle con el ratón: recorre todas, de la más grande a la más pequeña. */
export function PiecePicker({ target, selection, withTwin, sex, hiddenPieces, onView }: Props) {
  const all = target.models
    .filter((model) => model.sex === sex)
    .flatMap((model) => anatomyOf(model).pieces.map(({ twin }, index) => ({ model, index, twin })));
  if (all.length < 2) return null;

  const at = selection ? all.findIndex(({ model, index }) => model === selection.model && index === selection.pieces[0]) : -1;
  const current = all[at];
  const go = (step: number) => {
    const { model, index } = all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length];
    onView({ target: target.id, piece: { model: model.id, index } });
  };
  const isHidden = current && hiddenPieces(current.model.id).has(current.index);

  return (
    <section className="group">
      <h3>
        Pieza{' '}
        <small role="status">
          {current ? `${at + 1} de ${all.length}${isHidden ? ', oculta' : ''}` : `Las ${all.length} a la vez`}
        </small>
      </h3>
      <p className="hint">Pulsa una pieza en el modelo, o recórrelas aquí, para cambiar solo esa.</p>
      <div className="piece-picker">
        <button type="button" className="button" onClick={() => go(-1)}>
          Anterior
        </button>
        <button type="button" className="button" onClick={() => go(1)}>
          Siguiente
        </button>
        <button type="button" className="button" aria-pressed={!current} onClick={() => onView({ piece: null })}>
          Todas
        </button>
      </div>
      {current && current.twin !== null && (
        <label className="check">
          <input type="checkbox" checked={withTwin} onChange={(event) => onView({ withTwin: event.target.checked })} />
          <span>Cambiar también la del otro lado</span>
        </label>
      )}
    </section>
  );
}
