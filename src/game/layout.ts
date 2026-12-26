// Dónde está cada cosa dentro de la carpeta que elige la persona: puede ser la del port de PC (con `data` y `mods`) o
// una copia extraída del juego.
import type { GameSource } from './source.ts';

export interface GameLayout {
  /** Carpeta `nativeNX` del juego, con `/` al final (o vacío si es la propia carpeta elegida). */
  base: string;
  /** Carpeta de mods, con `/` al final, o `null` si no hay. */
  mods: string | null;
}

const BASES = ['data/romfs/nativeNX/', 'romfs/nativeNX/', 'nativeNX/', ''];

/** Busca los archivos del juego. `null` si la carpeta no es la del juego. */
export async function findLayout(source: GameSource): Promise<GameLayout | null> {
  for (const base of BASES) {
    const weapons = await source.list(`${base}arc/weapon`);
    if (!weapons.length) continue;
    const hasMods = (await source.list('mods')).length > 0;
    return { base, mods: hasMods ? 'mods/' : null };
  }
  return null;
}
