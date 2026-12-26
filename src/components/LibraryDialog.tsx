import { useEffect, useRef, type ReactNode } from 'react';
import './LibraryDialog.css';

interface Props {
  children: ReactNode;
  onClose: () => void;
}

/** En pantallas estrechas la biblioteca se abre encima de todo lo demás. */
export function LibraryDialog({ children, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="library-dialog" aria-label="Elegir una pieza" onClose={onClose}>
      <header>
        <h2>Elegir una pieza</h2>
        <button type="button" className="button button--primary" onClick={() => dialog.current?.close()}>
          Listo
        </button>
      </header>
      {children}
    </dialog>
  );
}
