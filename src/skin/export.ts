// Convierte los cambios en un mod instalable: un ZIP con archivos .arc «parciales», que llevan solo la textura cambiada.
// El juego los combina con los suyos al arrancar, así que el mod pesa poco, convive con otros y no reparte el resto.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { repack, unpack, writeArc, type ArcEntry } from '../formats/arc.ts';
import { encodeTexture } from '../formats/texture.ts';
import { bake } from './bake.ts';
import type { Edits, SkinEdit } from './edits.ts';

export interface ModInfo {
  name: string;
  author: string;
}

/** Nombre de carpeta válido en Windows y en el port (que se salta las que empiezan por `_`). */
export function folderName(name: string): string {
  const clean = name
    .normalize('NFD')
    .replace(/[^\w .()-]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[_. ]+|[. ]+$/g, '')
    .slice(0, 60)
    .trim();
  return clean || 'Mi skin';
}

/** Mods de los que salen las texturas de partida, sin repetir. */
export function borrowedMods(edits: Edits): string[] {
  return [...new Set([...edits.values()].map((edit) => edit.texture.mod).filter((mod) => mod !== null))];
}

function readme(edits: Edits, info: ModInfo): string {
  const items = [...new Set([...edits.values()].map((edit) => edit.item.title))];
  const mods = borrowedMods(edits);
  return [
    info.name,
    info.author && `Por ${info.author}`,
    '',
    'Cambia el aspecto de:',
    ...items.map((item) => `  - ${item}`),
    '',
    'Instalación en MHGURecomp (PC): copia la carpeta de este ZIP dentro de la carpeta mods del juego.',
    'Se activa y se ordena en la pestaña Mods de los ajustes. Si otro mod cambia lo mismo, gana el último de la lista.',
    'En emulador hace falta además el mod «Partial Arc Support».',
    ...(mods.length ? ['', `Hecho a partir de las texturas de: ${mods.join(', ')}. Pide permiso a su autor antes de publicarlo.`] : []),
    '',
    'Hecho con el Taller de skins de MHGU. Proyecto de aficionados sin relación con Capcom.',
  ]
    .filter((line) => typeof line === 'string')
    .join('\r\n');
}

function editedEntry(edit: SkinEdit): ArcEntry {
  const { entry } = edit.texture;
  return repack(entry, encodeTexture(unpack(entry), bake(edit)));
}

/** Crea el ZIP. Comprimir texturas lleva su tiempo, así que entre una y otra deja respirar a la página. */
export async function buildMod(
  edits: Edits,
  info: ModInfo,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<Uint8Array<ArrayBuffer>> {
  const folder = folderName(info.name);
  const byFile = new Map<string, ArcEntry[]>();
  let done = 0;
  for (const edit of edits.values()) {
    onProgress(done++, edits.size);
    await new Promise((resolve) => setTimeout(resolve));
    const entries = byFile.get(edit.texture.file) ?? [];
    entries.push(editedEntry(edit));
    byFile.set(edit.texture.file, entries);
  }
  onProgress(done, edits.size);

  const files: Zippable = { [`${folder}/LEEME.txt`]: strToU8(`\uFEFF${readme(edits, info)}`) };
  for (const [path, entries] of byFile) {
    files[`${folder}/romfs/nativeNX/partial/${folder}/${path}`] = writeArc(entries);
  }
  return zipSync(files, { level: 6 });
}
