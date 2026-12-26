import type { Picture } from '../formats/bytes.ts';
import { ARMOR } from '../game/catalog.ts';
import type { ItemTexture } from '../game/item.ts';
import type { OpenedItem } from '../app/use-opened-item.ts';
import { WHOLE, type EditorView } from '../app/use-editor-view.ts';
import type { Skin } from '../app/use-skin.ts';
import { changedTone } from '../skin/color.ts';
import { toHex } from '../skin/lab.ts';
import { summarize } from '../skin/summary.ts';
import { AdjustAll } from './AdjustAll.tsx';
import { Choice } from './Choice.tsx';
import { OwnImage } from './OwnImage.tsx';
import { Palette } from './Palette.tsx';
import { PigmentPicker } from './PigmentPicker.tsx';
import { TonePicker } from './TonePicker.tsx';

interface Props {
  opened: OpenedItem;
  skin: Skin;
  view: EditorView;
  /** Texturas que se están viendo (en una armadura, las del sexo elegido). */
  visible: ItemTexture[];
  pictures: ReadonlyMap<string, Picture>;
  /** El pigmento con el que sale de fábrica la armadura. */
  factory: string;
  onView: (change: Partial<EditorView>) => void;
  onSpotlight: (tone: number | null) => void;
}

/** Los controles de la pieza abierta. */
export function ColorPanel({ opened, skin, view, visible, pictures, factory, onView, onSpotlight }: Props) {
  const { edited, loaded, pieces } = opened;
  const { edits, edit } = skin;
  const piece = pieces.find(({ id }) => id === view.scope);
  const textures = piece ? piece.textures : pieces.flatMap((other) => other.textures);
  const { change, isMixed, isChanged, hasOnlyImages } = summarize(edits, textures);
  // Lo que el juego tiñe de lo que se está cambiando.
  const tinted = loaded.tinted.filter(({ part }) => !piece || part === piece.id);
  const untinted = tinted.filter(({ id }) => edits.untinted.has(id));
  const shown = textures.filter((texture) => visible.includes(texture));
  const tone = view.tone === null ? undefined : edited.palette[view.tone];

  if (!textures.length) {
    return <p className="hint">Esta pieza usa una textura que comparte con muchas otras, así que no se puede cambiar.</p>;
  }

  return (
    <>
      {pieces.length > 1 && (
        <Choice
          legend="Qué cambias"
          name="scope"
          value={piece ? piece.id : WHOLE}
          options={[
            { id: WHOLE, name: 'Todo' },
            ...pieces.map(({ id, name, textures: own }) => ({
              id,
              name,
              isChanged:
                own.some((texture) => edits.textures.has(texture.id)) ||
                loaded.tinted.some((file) => file.part === id && edits.untinted.has(file.id)),
            })),
          ]}
          onChange={(scope) => onView({ scope })}
        />
      )}
      {isMixed && <p className="hint">Hay piezas con cambios distintos. Lo que muevas aquí se aplica a todas.</p>}

      {!hasOnlyImages && edited.palette.length > 0 && (
        <Palette
          palette={edited.palette}
          change={change}
          selected={view.tone}
          onSelect={(selected) => onView({ tone: selected })}
          onSpotlight={onSpotlight}
        />
      )}
      {!hasOnlyImages && tone && view.tone !== null && (
        <TonePicker
          key={view.tone}
          tone={tone}
          current={toHex(changedTone(tone, view.tone, change))}
          isChanged={view.tone in change.tones}
          onChange={(color) => edit({ type: 'tone', item: edited, textures, tone: view.tone!, color })}
        />
      )}

      {tinted.length > 0 && (
        <PigmentPicker
          pigment={view.pigment}
          factory={factory}
          untinted={!untinted.length ? 'none' : untinted.length < tinted.length ? 'some' : 'all'}
          onPigment={(pigment) => onView({ pigment })}
          onTint={(isTinted) => edit({ type: 'tint', item: edited, files: tinted, isTinted })}
        />
      )}
      {!tinted.length && opened.item.category === ARMOR && (
        <p className="hint">
          El juego no tiñe {piece ? 'esta parte' : 'esta armadura'}: el tono que elijas en casa no le cambia nada.
        </p>
      )}

      <AdjustAll change={change} onChange={(values) => edit({ type: 'adjust', item: edited, textures, values })} />

      <section className="group">
        <h3>Tu propio dibujo</h3>
        {shown.length === 1 ? (
          <>
            <p className="hint">
              Descarga la textura, píntala en el programa que quieras y vuelve a ponerla. Donde tu imagen sea transparente se
              verá la del juego.
            </p>
            <OwnImage
              key={shown[0].id}
              texture={shown[0]}
              picture={pictures.get(shown[0].id) ?? shown[0].picture}
              image={edits.textures.get(shown[0].id)?.image ?? null}
              onChange={(image) => edit({ type: 'image', item: edited, texture: shown[0], image })}
            />
          </>
        ) : (
          <p className="hint">Elige una sola pieza arriba para descargar su textura o ponerle un dibujo.</p>
        )}
      </section>

      <button
        type="button"
        className="button"
        disabled={!isChanged && !untinted.length}
        onClick={() => edit({ type: 'reset', ids: [...textures, ...tinted].map(({ id }) => id) })}
      >
        {piece ? 'Quitar los cambios de color de esta parte' : 'Quitar todos los cambios de color'}
      </button>
    </>
  );
}
