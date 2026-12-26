import { useCallback, useEffect, useState } from 'react';
import type { Game } from './use-game.ts';

const readHash = (): string => location.hash.slice(1);

/** La pieza elegida. Va en la dirección (`#w01/150`), así que al recargar la página se vuelve a la misma. */
export function useSelectedId(game: Game | null): [string | null, (id: string) => void] {
  const [id, setId] = useState(readHash);

  useEffect(() => {
    const onChange = () => setId(readHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const select = useCallback((next: string) => {
    // `replaceState` y no `location.hash`: recorrer la lista con las flechas no debe llenar el historial.
    history.replaceState(null, '', `#${next}`);
    setId(next);
  }, []);

  if (!game) return [null, select];
  const exists = game.catalog.some((item) => item.id === id);
  return [exists ? id : (game.catalog[0]?.id ?? null), select];
}
