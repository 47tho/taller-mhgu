import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { messageOf } from '../app/use-game.ts';
import { categoryName } from '../game/catalog.ts';
import { borrowedMods, buildMod, folderName } from '../skin/export.ts';
import type { Edits } from '../skin/edits.ts';
import { download } from '../skin/images.ts';
import { editedItems, isReshaped, untintedParts } from '../skin/summary.ts';
import './ModDialog.css';

interface Props {
  edits: Edits;
  isDemo: boolean;
  onRemove: (itemId: string) => void;
  onDownloaded: () => void;
  onClose: () => void;
}

const AUTHOR_KEY = 'taller-mhgu:author';

/** Poner nombre al mod, repasar qué lleva y descargarlo. */
export function ModDialog({ edits, isDemo, onRemove, onDownloaded, onClose }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('Mi skin');
  const [author, setAuthor] = useState(() => localStorage.getItem(AUTHOR_KEY) ?? '');
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const items = editedItems(edits);
  const mods = borrowedMods(edits);

  useEffect(() => dialog.current?.showModal(), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFolder(null);
    localStorage.setItem(AUTHOR_KEY, author.trim());
    try {
      const info = { name: name.trim() || 'Mi skin', author: author.trim() };
      const zip = await buildMod(edits, info, (done, total) => setProgress(`Preparando textura ${Math.min(done + 1, total)} de ${total}…`));
      download(new Blob([zip], { type: 'application/zip' }), `${folderName(info.name)}.zip`);
      setFolder(folderName(info.name));
      onDownloaded();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setProgress(null);
    }
  };

  return (
    <dialog ref={dialog} className="dialog mod-dialog" aria-labelledby={`${id}-title`} onClose={onClose}>
      <form onSubmit={submit}>
        <h2 id={`${id}-title`}>Crear el mod</h2>
        <div className="mod-dialog__fields">
          <label htmlFor={`${id}-name`}>Nombre</label>
          <input id={`${id}-name`} type="text" className="field" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
          <label htmlFor={`${id}-author`}>Autor (opcional)</label>
          <input id={`${id}-author`} type="text" className="field" value={author} maxLength={60} onChange={(event) => setAuthor(event.target.value)} />
        </div>

        <h3>Qué cambia</h3>
        <ul className="mod-dialog__items">
          {items.map((item) => (
            <li key={item.id}>
              <span>
                {item.title}{' '}
                <small>
                  {categoryName(item.category)}
                  {isReshaped(edits, item.id) && ', forma retocada'}
                  {untintedParts(edits, item.id).length > 0 && ', sin pigmento'}
                </small>
              </span>
              <button type="button" className="button button--quiet" onClick={() => onRemove(item.id)}>
                Quitar<span className="visually-hidden"> {item.title}</span>
              </button>
            </li>
          ))}
        </ul>
        {!items.length && <p className="hint">Ya no queda ningún cambio. Cierra y cambia algo para crear el mod.</p>}

        {isDemo && <p className="hint">Es una skin del equipo de ejemplo: sirve para ver cómo queda el mod, pero en el juego no cambia nada.</p>}
        {mods.length > 0 && (
          <p className="hint">
            Parte de los archivos de {mods.join(', ')}. Para ti, úsala sin problema; antes de publicarla, pide permiso a su autor.
          </p>
        )}
        {(edits.shapes.size > 0 || edits.models.size > 0) && (
          <p className="hint">
            Lleva modelos del juego con las medidas cambiadas, que siguen siendo de Capcom. Para ti, sin problema; tenlo en cuenta antes de
            publicarlo.
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {folder && (
          <div className="mod-dialog__done" role="status">
            <strong>Descargado: {folder}.zip</strong>
            <p>
              Descomprímelo y copia la carpeta «{folder}» dentro de la carpeta «mods» del juego. Si el juego estaba abierto, ciérralo y
              vuelve a abrirlo.
            </p>
          </div>
        )}

        <div className="mod-dialog__buttons">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            Cerrar
          </button>
          <button type="submit" className="button button--primary" disabled={!items.length || progress !== null}>
            {progress ?? 'Descargar (.zip)'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
