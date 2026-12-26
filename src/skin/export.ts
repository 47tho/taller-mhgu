// Convierte los cambios en un mod instalable: un ZIP con archivos .arc «parciales», que llevan solo lo que se ha cambiado.
// El juego los combina con los suyos al arrancar, así que el mod pesa poco, convive con otros y no reparte el resto.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { repack, unpack, writeArc, type ArcEntry } from '../formats/arc.ts';
import { withoutTint } from '../formats/materials.ts';
import { encodeTexture } from '../formats/texture.ts';
import { bake } from './bake.ts';
import type { Edits, ShapeEdit, SkinEdit, Untinted } from './edits.ts';
import { writeShape } from './shape.ts';
import { editedItems, isRemodeled, isReshaped, untintedParts } from './summary.ts';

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

/** Mods de los que salen los archivos de partida, sin repetir. */
export function borrowedMods({ textures, untinted, shapes, models }: Edits): string[] {
  const sources = [
    ...[...textures.values()].map((edit) => edit.texture),
    ...[...untinted.values()].map(({ file }) => file),
    ...[...shapes.values(), ...models.values()].map(({ model }) => model),
  ];
  return [...new Set(sources.map(({ mod }) => mod).filter((mod) => mod !== null))];
}

function readme(edits: Edits, info: ModInfo): string {
  const mods = borrowedMods(edits);
  const items = editedItems(edits).map(({ id, title }) => {
    const parts = untintedParts(edits, id);
    const notes = [
      isRemodeled(edits, id) ? 'modelo cambiado en Blender' : isReshaped(edits, id) && 'forma retocada',
      parts.length > 0 && `sin pigmento: ${parts.join(', ').toLowerCase()}`,
    ].filter(Boolean);
    return notes.length ? `${title} (${notes.join('; ')})` : title;
  });
  return [
    info.name,
    info.author && `Por ${info.author}`,
    '',
    'Cambia el aspecto de:',
    ...items.map((item) => `  - ${item}`),
    ...(edits.untinted.size ? ['', 'Sin pigmento: el tono de armadura que elijas en casa no cambia esas partes, que se ven con los colores del mod.'] : []),
    '',
    ...(edits.shapes.size || edits.models.size
      ? ['Forma retocada: lleva modelos del juego cambiados. Siguen siendo de Capcom: tenlo en cuenta antes de publicarlo.', '']
      : []),
    'Instalación en MHGURecomp (PC): copia la carpeta de este ZIP dentro de la carpeta mods del juego.',
    'Se activa y se ordena en la pestaña Mods de los ajustes. Si otro mod cambia lo mismo, gana el último de la lista.',
    'En emulador hace falta además el mod «Partial Arc Support».',
    ...(mods.length ? ['', `Hecho a partir de los archivos de: ${mods.join(', ')}. Pide permiso a su autor antes de publicarlo.`] : []),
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

const untintedEntry = ({ file: { entry } }: Untinted): ArcEntry => repack(entry, withoutTint(unpack(entry)));

const reshapedEntry = ({ model, shape }: ShapeEdit): ArcEntry =>
  repack(model.entry, writeShape(unpack(model.entry), model, shape));

/** Crea el ZIP. Comprimir texturas lleva su tiempo, así que entre una y otra deja respirar a la página. */
export async function buildMod(
  edits: Edits,
  info: ModInfo,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<Uint8Array<ArrayBuffer>> {
  const folder = folderName(info.name);
  const byFile = new Map<string, ArcEntry[]>();
  const add = (path: string, entry: ArcEntry) => byFile.set(path, [...(byFile.get(path) ?? []), entry]);
  const { textures, untinted, shapes, models } = edits;
  let done = 0;
  for (const edit of textures.values()) {
    onProgress(done++, textures.size);
    await new Promise((resolve) => setTimeout(resolve));
    add(edit.texture.file, editedEntry(edit));
  }
  for (const piece of untinted.values()) add(piece.file.file, untintedEntry(piece));
  for (const edit of shapes.values()) add(edit.model.file, reshapedEntry(edit));
  // Los que además tienen medidas ya van dentro de los de arriba.
  for (const [id, { own }] of models) if (!shapes.has(id)) add(own.file, own.entry);

  const files: Zippable = { [`${folder}/LEEME.txt`]: strToU8(`\uFEFF${readme(edits, info)}`) };
  for (const [path, entries] of byFile) {
    files[`${folder}/romfs/nativeNX/partial/${folder}/${path}`] = writeArc(entries);
  }
  return zipSync(files, { level: 6 });
}
