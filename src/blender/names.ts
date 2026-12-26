// Cómo se llama cada cosa en Blender. Los nombres son lo único que sobrevive al viaje de ida y vuelta: Blender no guarda
// los datos sueltos que se le añaden a un .glb si no se le pide al exportar.
import type { ItemMesh, ItemModel } from '../game/item.ts';

/** Blender trabaja en metros, y el juego en centímetros. */
export const TO_METERS = 0.01;

export const fileNameOf = ({ id }: { id: string }): string => id.slice(id.lastIndexOf('\\') + 1);

/** Lo de entre corchetes es lo que permite reconocer la pieza a la vuelta: el archivo y su puesto en él. */
export const nameOf = (part: string, number: number, model: ItemModel, { blend, index }: ItemMesh): string =>
  `${part} ${number}${blend === 'add' ? ' (brillo)' : ''} [${fileNameOf(model)}:${index}]`;

export interface Tag {
  file: string;
  index: number;
}

/** Blender añade un número a los nombres repetidos («… [one150:3].001»), así que se busca en cualquier sitio. */
export function readTag(name = ''): Tag | null {
  const found = /\[([\w-]+):(\d+)\]/.exec(name);
  return found && { file: found[1], index: Number(found[2]) };
}

export const skeletonName = (part: string, model: ItemModel): string => `${part} [${fileNameOf(model)}]`;

export const readSkeletonName = (name = ''): string | null => /\[([\w-]+)\]/.exec(name)?.[1] ?? null;

export const boneName = (index: number): string => `Hueso ${index}`;

export function readBoneName(name = ''): number | null {
  const found = /^Hueso (\d+)/.exec(name);
  return found && Number(found[1]);
}
