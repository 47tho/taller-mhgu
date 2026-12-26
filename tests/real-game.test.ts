// Pruebas con tu copia del juego. Solo se ejecutan si `.env.local` dice dónde está (MHGU_DIR); si no, se saltan. No
// escriben nada: leen el juego, crean un mod en memoria y comprueban que el juego lo entendería.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { readArc, unpack } from '../src/formats/arc.ts';
import { decodeTexture, readTextureInfo } from '../src/formats/texture.ts';
import { CATEGORIES, loadCatalog, type CatalogItem } from '../src/game/catalog.ts';
import { loadItem, type OpenArc } from '../src/game/item.ts';
import { findLayout } from '../src/game/layout.ts';
import { listMods, openActiveArc } from '../src/game/mods.ts';
import type { GameSource } from '../src/game/source.ts';
import { bake } from '../src/skin/bake.ts';
import { applyAction } from '../src/skin/edits.ts';
import { buildMod } from '../src/skin/export.ts';
import { findPalette } from '../src/skin/palette.ts';
import { alphaOf, colorError } from './helpers.ts';

const folder = process.env.MHGU_DIR;

/** Una carpeta del disco, leída como lo haría el navegador. */
const disk = (root: string): GameSource => ({
  label: path.basename(root),
  open: async (file) => {
    const bytes = await readFile(path.join(root, file)).catch(() => null);
    return bytes && new Blob([bytes]);
  },
  list: async (dir) => {
    const items = await readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
    return items.map((item) => ({ name: item.name, isFolder: item.isDirectory() }));
  },
});

describe.skipIf(!folder)('tu juego', () => {
  let catalog: CatalogItem[];
  let openArc: OpenArc;

  beforeAll(async () => {
    const source = disk(folder!);
    const layout = await findLayout(source);
    if (!layout) throw new Error('MHGU_DIR no es la carpeta del juego: es la que tiene «data» dentro.');
    const mods = await listMods(source, layout);
    catalog = await loadCatalog(source, layout);
    openArc = (file) => openActiveArc(source, layout, mods, file);
  });

  it('tiene más de mil armas y quinientas armaduras, todas con nombre', () => {
    expect(catalog.filter(({ category }) => category !== 'armor').length).toBeGreaterThan(1000);
    expect(catalog.filter(({ category }) => category === 'armor').length).toBeGreaterThan(500);
    expect(catalog.filter(({ title }) => title.startsWith('Modelo '))).toEqual([]);
  });

  it.each(CATEGORIES)('$name: se abre, se pinta y el mod se vuelve a leer', async ({ id: category }) => {
    const items = catalog.filter((item) => item.category === category);
    const { id, title, ...rest } = items[items.length >> 1];
    const { models, textures } = await loadItem({ id, title, ...rest }, openArc);
    const palette = findPalette(models.flatMap((model) => model.meshes));
    expect(models.length).toBeGreaterThan(0);
    expect(palette.length).toBeGreaterThan(0);

    const item = { id, title, category, palette };
    const editable = textures.filter((texture) => texture.editable).slice(0, 2);
    const edits = applyAction(new Map(), { type: 'tone', item, textures: editable, tone: 0, color: '#1e50c8' });
    const zip = unzipSync(await buildMod(edits, { name: 'Prueba', author: '' }));
    for (const edit of edits.values()) {
      const file = zip[`Prueba/romfs/nativeNX/partial/Prueba/${edit.texture.file}`];
      const entry = (await readArc(new Blob([file]))).find(({ name }) => name === edit.texture.id)!;
      const result = decodeTexture(unpack(entry));
      expect(readTextureInfo(unpack(entry))).toEqual(readTextureInfo(unpack(edit.texture.entry)));
      expect(colorError(result, bake(edit))).toBeLessThan(8);
      expect(alphaOf(result)).toEqual(alphaOf(edit.texture.picture));
    }
  });
});
