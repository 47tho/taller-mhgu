import { useRef, useState } from 'react';
import type { EditorView } from '../app/use-editor-view.ts';
import { messageOf } from '../app/use-game.ts';
import type { OpenedItem } from '../app/use-opened-item.ts';
import type { Skin } from '../app/use-skin.ts';
import { toBlender } from '../blender/export.ts';
import { fromBlender } from '../blender/import.ts';
import type { Picture } from '../formats/bytes.ts';
import type { Sex } from '../game/catalog.ts';
import type { ItemModel } from '../game/item.ts';
import { download } from '../skin/images.ts';
import { NO_SHAPE } from '../skin/shape.ts';

interface Props {
  opened: OpenedItem;
  skin: Skin;
  sex: Sex | null;
  pictures: ReadonlyMap<string, Picture>;
  tints: ReadonlyMap<string, string>;
  onView: (change: Partial<EditorView>) => void;
}

const list = new Intl.ListFormat('es');
const SEX_NAMES: Record<Sex, string> = { m: 'hombre', f: 'mujer' };

/** Sacar el modelo para cambiarlo en Blender, y volver a ponerlo. */
export function BlenderPanel({ opened, skin, sex, pictures, tints, onView }: Props) {
  const { edited, item, loaded, originals, targets } = opened;
  const { edits, edit } = skin;
  const input = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const models = loaded.models.filter((model) => model.sex === sex);
  const own = models.filter(({ id }) => edits.models.has(id));
  const shapeOf = ({ id }: ItemModel) => edits.shapes.get(id)?.shape ?? NO_SHAPE;
  const nameOf = ({ id }: ItemModel) => targets.find((target) => target.models.some((model) => model.id === id))?.name ?? 'Pieza';

  const run = async (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    setNotes([]);
    try {
      await task();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setIsBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const parts = models.map((model) => ({ name: nameOf(model), model, shape: shapeOf(model) }));
      const file = await toBlender(parts, { pictures, tints });
      const title = item.title.replace(/[\\/:*?"<>|]/g, '');
      download(new Blob([file], { type: 'model/gltf-binary' }), `${title}${sex ? ` - ${SEX_NAMES[sex]}` : ''}.glb`);
    });

  const place = (file: File | undefined) =>
    file &&
    run(async () => {
      const current = models.map((model) => ({
        original: originals.find(({ id }) => id === model.id)!,
        current: model,
        shape: shapeOf(model),
      }));
      const { changed, ignored } = fromBlender(new Uint8Array(await file.arrayBuffer()), current);
      if (changed.length) {
        onView({ piece: null });
        edit({ type: 'import-models', item: edited, models: changed, fileName: file.name });
      }
      setNotes([
        changed.length
          ? `Puesto: ${list.format(changed.map(({ original }) => nameOf(original)))}.`
          : 'El archivo es igual que lo que ya se ve: no hay nada que cambiar.',
        ...(ignored.length
          ? [`Se ha quedado fuera: ${list.format(ignored)}. En Blender, dale uno de los materiales de la pieza para que entre.`]
          : []),
      ]);
    });

  return (
    <section
      className="group"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void place(event.dataTransfer.files[0]);
      }}
    >
      <h3>
        Blender <small>{own.length ? `Modelo propio en ${list.format(own.map(nameOf))}` : 'Cambia el modelo por tu cuenta'}</small>
      </h3>
      <button type="button" className="button" disabled={isBusy} onClick={() => void save()}>
        Descargar modelo (.glb)
      </button>
      <button type="button" className="button" disabled={isBusy} onClick={() => input.current?.click()}>
        Poner mi modelo
      </button>
      {own.length > 0 && (
        <button
          type="button"
          className="button button--quiet"
          onClick={() => {
            onView({ piece: null });
            edit({ type: 'remove-models', models: own });
            setNotes([]);
          }}
        >
          Quitar mi modelo
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept=".glb"
        hidden
        onChange={(event) => {
          void place(event.target.files?.[0]);
          // Vacío, para poder elegir otra vez el mismo archivo después de cambiarlo.
          event.target.value = '';
        }}
      />
      <div role="status">
        {notes.map((note) => (
          <p key={note} className="hint">
            {note}
          </p>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <details>
        <summary>Cómo se hace</summary>
        <ol className="hint">
          <li>En Blender: Archivo › Importar › glTF 2.0, y abre el archivo descargado.</li>
          <li>Cambia, añade o borra lo que quieras. Lo nuevo tiene que usar uno de los materiales de la pieza.</li>
          <li>Archivo › Exportar › glTF 2.0, con el formato .glb y, si usas modificadores, «Aplicar modificadores».</li>
          <li>Pulsa «Poner mi modelo». Los dibujos pintados en Blender no vuelven: ponlos en Color › Tu propio dibujo.</li>
        </ol>
      </details>
    </section>
  );
}
