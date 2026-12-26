import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCatalog, type CatalogItem } from '../game/catalog.ts';
import type { OpenArc } from '../game/item.ts';
import { findLayout } from '../game/layout.ts';
import { listMods, openActiveArc, type Mod } from '../game/mods.ts';
import { DevServerSource, DirectorySource, type GameSource } from '../game/source.ts';
import { lastFolder, pickFolder, reopenFolder } from './folder.ts';

/** Nombre de la carpeta que sirve `npm run dev`, o `null`. Lo pone `dev/game-folder.ts`. */
declare const __DEV_GAME__: string | null;

export interface Game {
  label: string;
  /** El equipo de prácticas que trae el taller, para quien no tenga el juego. */
  isDemo: boolean;
  catalog: CatalogItem[];
  mods: Mod[];
  openArc: OpenArc;
}

export interface GameState {
  game: Game | null;
  isLoading: boolean;
  error: string | null;
  /** Carpeta de la última visita, si el navegador pide permiso para volver a leerla. */
  remembered: string | null;
  chooseFolder: () => void;
  reopenRemembered: () => void;
}

async function openGame(source: GameSource, isDemo = false): Promise<Game> {
  const layout = await findLayout(source);
  if (!layout) {
    throw new Error(
      `En «${source.label}» no están los archivos del juego. Elige la carpeta donde está mhgurecomp.exe, la que tiene «data» y «mods» dentro.`,
    );
  }
  const [catalog, mods] = await Promise.all([loadCatalog(source, layout), listMods(source, layout)]);
  return {
    label: source.label,
    isDemo,
    catalog,
    mods,
    openArc: (path) => openActiveArc(source, layout, mods, path),
  };
}

async function openDemo(): Promise<Game> {
  const { createDemo } = await import('../demo/index.ts');
  return openGame(createDemo(), true);
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** El juego abierto. Al entrar abre la última carpeta si puede y, si no, el equipo de ejemplo. */
export function useGame(): GameState {
  const [game, setGame] = useState<Game | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remembered, setRemembered] = useState<FileSystemDirectoryHandle | null>(null);
  const isStarted = useRef(false);

  /** Abre algo sin perder lo que ya había si falla. `null` es que la persona ha cancelado. */
  const load = useCallback(async (open: () => Promise<Game | null>) => {
    setIsLoading(true);
    setError(null);
    try {
      const opened = await open();
      if (opened) {
        setGame(opened);
        setRemembered(null);
      }
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isStarted.current) return;
    isStarted.current = true;
    const start = async () => {
      const last = __DEV_GAME__ ? null : await lastFolder();
      await load(async () => {
        if (__DEV_GAME__) return openGame(new DevServerSource(__DEV_GAME__));
        // Si la carpeta ya no está donde estaba, se sigue con el ejemplo.
        const opened = last?.isAllowed ? await openGame(new DirectorySource(last.handle)).catch(() => null) : null;
        return opened ?? openDemo();
      });
      if (last && !last.isAllowed) setRemembered(last.handle);
    };
    void start();
  }, [load]);

  const chooseFolder = useCallback(() => {
    void load(async () => {
      const source = await pickFolder();
      return source && openGame(source);
    });
  }, [load]);

  const reopenRemembered = useCallback(() => {
    if (!remembered) return;
    void load(async () => {
      const source = await reopenFolder(remembered);
      return source && openGame(source);
    });
  }, [load, remembered]);

  return { game, isLoading, error, remembered: remembered?.name ?? null, chooseFolder, reopenRemembered };
}
