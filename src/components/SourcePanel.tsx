import { useState } from 'react';
import type { GameState } from '../app/use-game.ts';
import './SourcePanel.css';

interface Props {
  state: GameState;
  /** Hay cambios sin descargar, que se pierden al abrir otra carpeta. */
  hasUnsaved: boolean;
}

/** De qué juego salen las piezas, y el botón para abrir otra carpeta. */
export function SourcePanel({ state, hasUnsaved }: Props) {
  const { game, isLoading, error, remembered, chooseFolder, reopenRemembered } = state;
  const [isAsking, setIsAsking] = useState(false);
  const isDemo = game?.isDemo ?? true;

  if (isAsking) {
    return (
      <section className="source" aria-label="Carpeta del juego">
        <p role="alert">
          <strong>Tienes cambios sin descargar.</strong> Si abres otra carpeta, se pierden.
        </p>
        <div className="source__buttons">
          <button type="button" className="button button--primary" autoFocus onClick={() => setIsAsking(false)}>
            Seguir aquí
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              setIsAsking(false);
              chooseFolder();
            }}
          >
            Abrir otra carpeta
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={isDemo ? 'source source--invite' : 'source'} aria-label="Carpeta del juego">
      {isDemo ? (
        <>
          <h2>Abre tu juego</h2>
          <p>
            Esto es equipo de ejemplo. Elige la carpeta donde tienes MHGURecomp y aquí saldrán todas sus armas y armaduras. Los
            archivos no salen de tu ordenador.
          </p>
        </>
      ) : (
        <p>
          <strong>{game!.label}</strong>
          <br />
          {game!.mods.length ? `Con el aspecto que le dan tus mods: ${game!.mods.map((mod) => mod.name).join(', ')}` : 'Sin mods de aspecto'}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {remembered && (
        <button type="button" className="button button--primary" disabled={isLoading} onClick={reopenRemembered}>
          Volver a abrir «{remembered}»
        </button>
      )}
      <button
        type="button"
        className={isDemo && !remembered ? 'button button--primary' : 'button'}
        disabled={isLoading}
        onClick={hasUnsaved ? () => setIsAsking(true) : chooseFolder}
      >
        {isLoading ? 'Abriendo…' : isDemo ? 'Elegir la carpeta' : 'Abrir otra carpeta'}
      </button>
    </section>
  );
}
