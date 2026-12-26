import type { EditorView } from '../app/use-editor-view.ts';
import { selectionOf } from '../app/use-editor-view.ts';
import type { OpenedItem } from '../app/use-opened-item.ts';
import type { Skin } from '../app/use-skin.ts';
import { ARMOR, type Sex } from '../game/catalog.ts';
import { anatomyOf } from '../skin/anatomy.ts';
import { factorOf, NO_SHAPE, NO_STRETCH, type Stretch } from '../skin/shape.ts';
import { Choice } from './Choice.tsx';
import { PiecePicker } from './PiecePicker.tsx';
import { Slider } from './Slider.tsx';

interface Props {
  opened: OpenedItem;
  skin: Skin;
  view: EditorView;
  sex: Sex | null;
  onView: (change: Partial<EditorView>) => void;
}

const times = new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const asFactor = (value: number): string => `×${times.format(factorOf(value))}`;

const CONTROLS: { key: keyof Stretch; weapon: string; armor: string; describe?: (value: number) => string }[] = [
  { key: 'size', weapon: 'Tamaño', armor: 'Tamaño', describe: asFactor },
  { key: 'length', weapon: 'Largo', armor: 'Alto', describe: asFactor },
  { key: 'width', weapon: 'Ancho', armor: 'Ancho', describe: asFactor },
  { key: 'depth', weapon: 'Grosor', armor: 'Fondo', describe: asFactor },
  { key: 'volume', weapon: 'Volumen', armor: 'Volumen' },
];

/** Los controles de la forma: del modelo entero o de una de sus piezas sueltas. */
export function ShapePanel({ opened, skin, view, sex, onView }: Props) {
  const { edited, targets } = opened;
  const { edits, edit } = skin;
  const isArmor = opened.item.category === ARMOR;
  const target = targets.find(({ id }) => id === view.target) ?? targets[0];
  const selection = selectionOf(opened, view, sex);
  // El modelo entero cambia en los dos cuerpos; una pieza suelta, solo en el que se ve: cada cuerpo tiene las suyas.
  const models = selection ? [selection.model] : target.models;
  const pieces = selection?.pieces ?? null;
  const shapeOf = (id: string) => edits.shapes.get(id)?.shape ?? NO_SHAPE;
  const shape = shapeOf(models[0].id);
  const stretch = pieces ? (shape.pieces.get(pieces[0]) ?? NO_STRETCH) : shape.whole;
  const isHidden = pieces
    ? pieces.every((piece) => shape.hidden.has(piece))
    : models.every((model) => shapeOf(model.id).hidden.size === anatomyOf(model).pieces.length);
  const hiddenCount = target.models.reduce((sum, model) => sum + shapeOf(model.id).hidden.size, 0);

  return (
    <>
      {targets.length > 1 && (
        <Choice
          legend="Qué cambias"
          name="target"
          value={target.id}
          options={targets.map(({ id, name, models: own }) => ({
            id,
            name,
            isChanged: own.some((model) => edits.shapes.has(model.id)),
          }))}
          onChange={(id) => onView({ target: id, piece: null })}
        />
      )}

      <PiecePicker target={target} selection={selection} withTwin={view.withTwin} sex={sex} hiddenPieces={(id) => shapeOf(id).hidden} onView={onView} />

      <section className="group">
        <h3>
          Medidas <small>{selection ? (selection.pieces.length > 1 ? 'De estas dos piezas' : 'De esta pieza') : 'De todo'}</small>
        </h3>
        {CONTROLS.map(({ key, weapon, armor, describe }) => (
          <Slider
            key={key}
            label={isArmor ? armor : weapon}
            value={stretch[key]}
            min={-100}
            max={100}
            describe={describe}
            isRelative
            onChange={(value) => edit({ type: 'stretch', item: edited, models, pieces, values: { [key]: value } })}
          />
        ))}
      </section>

      <label className="check">
        <input
          type="checkbox"
          checked={isHidden}
          onChange={(event) => edit({ type: 'hide', item: edited, models, pieces, isHidden: event.target.checked })}
        />
        <span>
          {!selection ? `Ocultar «${target.name}»` : selection.pieces.length > 1 ? 'Ocultar estas dos piezas' : 'Ocultar esta pieza'}
          {isArmor && <small>Debajo no hay cuerpo: si la pieza tapaba un hueco, se verá.</small>}
        </span>
      </label>
      {hiddenCount > 0 && !(isHidden && !selection) && (
        <button
          type="button"
          className="button"
          onClick={() => edit({ type: 'hide', item: edited, models: target.models, pieces: null, isHidden: false })}
        >
          Volver a enseñar lo oculto ({hiddenCount})
        </button>
      )}

      <p className="hint">
        Cambia el aspecto. No está comprobado que cambie el alcance de los golpes, así que no cuentes con ello.
        {isArmor && opened.sexes.length > 1 && ' Las medidas de la parte entera valen para los dos cuerpos; las de una pieza, para el que ves.'}
      </p>
      <button
        type="button"
        className="button"
        disabled={!target.models.some((model) => edits.shapes.has(model.id))}
        onClick={() => edit({ type: 'reset-shape', models: target.models })}
      >
        Devolver la forma original
      </button>
    </>
  );
}
