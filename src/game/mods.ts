// Qué archivo usa de verdad el juego. MHGURecomp carga las carpetas de `mods` en orden y el último mod que cambia algo
// gana, archivo por archivo dentro de cada .arc. Una skin tiene que partir de ese resultado: si llevas un pack HD, de
// la textura HD y no de la original.
import { readArc, type ArcEntry } from '../formats/arc.ts';
import type { GameLayout } from './layout.ts';
import type { GameSource } from './source.ts';

export interface Mod {
  name: string;
  /** Carpetas que ocupan el lugar de `nativeNX`, en el orden en que se aplican. Todas acaban en `/`. */
  roots: string[];
}

export interface ActiveEntry extends ArcEntry {
  /** Mod del que sale, o `null` si es la del juego. */
  mod: string | null;
}

const byName = (a: string, b: string): number => a.toLowerCase().localeCompare(b.toLowerCase());

async function folderNames(source: GameSource, path: string): Promise<string[]> {
  const items = await source.list(path);
  return items.filter((item) => item.isFolder).map((item) => item.name).sort(byName);
}

/** El port encuentra `romfs` hasta tres niveles por debajo de la carpeta del mod. */
async function findRomfs(source: GameSource, path: string, depth = 3): Promise<string | null> {
  const names = await folderNames(source, path);
  if (names.includes('romfs')) return `${path}/romfs`;
  if (!depth) return null;
  for (const name of names) {
    const found = await findRomfs(source, `${path}/${name}`, depth - 1);
    if (found) return found;
  }
  return null;
}

/** `load_order.txt`: un mod por línea; los desactivados empiezan por `# off: `. */
export function parseLoadOrder(text: string): { order: string[]; off: Set<string> } {
  const order: string[] = [];
  const off = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const disabled = line.match(/^#\s*off:\s*(.+?)\s*$/);
    if (disabled) off.add(disabled[1]);
    else if (line.trim() && !line.startsWith('#')) order.push(line.trim());
  }
  return { order, off };
}

/** El archivo puede estar en UTF-8 o en la codificación de Windows (si un nombre lleva tildes). */
async function readTextFile(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Mods activos que cambian armas o armaduras, en el orden en que se cargan. */
export async function listMods(source: GameSource, layout: GameLayout): Promise<Mod[]> {
  if (!layout.mods) return [];
  const orderFile = await source.open(`${layout.mods}load_order.txt`);
  const { order, off } = parseLoadOrder(orderFile ? await readTextFile(orderFile) : '');

  const folders = (await folderNames(source, layout.mods)).filter((name) => !name.startsWith('_') && !off.has(name));
  // Los que no salen en la lista se cargan después de los que sí.
  const position = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length);
  folders.sort((a, b) => position(a) - position(b));

  const mods = await Promise.all(
    folders.map(async (name): Promise<Mod | null> => {
      const romfs = await findRomfs(source, `${layout.mods}${name}`);
      if (!romfs) return null;
      const native = `${romfs}/nativeNX/`;
      const partials = await folderNames(source, `${native}partial`);
      const roots = [native, ...partials.map((folder) => `${native}partial/${folder}/`)];
      const touchesModels = await Promise.all(roots.map((root) => source.list(`${root}arc`)));
      return { name, roots: roots.filter((_, i) => touchesModels[i].length > 0) };
    }),
  );
  return mods.filter((mod) => mod !== null && mod.roots.length > 0) as Mod[];
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Abre un .arc del juego con los cambios de los mods ya aplicados. `null` si el juego no lo tiene. */
export async function openActiveArc(
  source: GameSource,
  layout: GameLayout,
  mods: Mod[],
  path: string,
): Promise<ActiveEntry[] | null> {
  const original = await source.open(layout.base + path);
  if (!original) return null;
  const game = await readArc(original);
  const active = game.map((entry): ActiveEntry => ({ ...entry, mod: null }));

  const copies = await Promise.all(
    mods.flatMap((mod) => mod.roots.map(async (root) => ({ mod: mod.name, file: await source.open(root + path) }))),
  );
  for (const { mod, file } of copies) {
    if (!file) continue;
    for (const entry of await readArc(file)) {
      const at = active.findIndex((other) => other.name === entry.name && other.type === entry.type);
      if (at < 0) active.push({ ...entry, mod });
      // Lo que el mod deja igual que el juego no cuenta como cambio suyo.
      else if (!game[at] || !sameBytes(entry.packed, game[at].packed)) active[at] = { ...entry, mod };
    }
  }
  return active;
}
