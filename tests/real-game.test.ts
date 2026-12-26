// Pruebas con tu copia del juego. Solo se ejecutan si `.env.local` dice dónde está (MHGU_DIR); si no, se saltan. No
// escriben nada: leen el juego, crean un mod en memoria y comprueban que el juego lo entendería.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { readArc, unpack } from '../src/formats/arc.ts';
import { readMaterials } from '../src/formats/materials.ts';
import { openModel, readModel } from '../src/formats/model.ts';
import { reshapeModel } from '../src/formats/reshape.ts';
import { decodeTexture, readTextureInfo } from '../src/formats/texture.ts';
import { CATEGORIES, loadCatalog, type CatalogItem, type Sex } from '../src/game/catalog.ts';
import { loadItem, type OpenArc } from '../src/game/item.ts';
import { findLayout } from '../src/game/layout.ts';
import { listMods, openActiveArc } from '../src/game/mods.ts';
import { PIGMENTS, readColors } from '../src/game/pigments.ts';
import type { GameSource } from '../src/game/source.ts';
import { anatomyOf } from '../src/skin/anatomy.ts';
import { bake } from '../src/skin/bake.ts';
import { applyAction, NO_EDITS } from '../src/skin/edits.ts';
import { buildMod } from '../src/skin/export.ts';
import { findPalette } from '../src/skin/palette.ts';
import { bendModel, NO_STRETCH, writeShape, type Shape } from '../src/skin/shape.ts';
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
    const edits = applyAction(NO_EDITS, { type: 'tone', item, textures: editable, tone: 0, color: '#1e50c8' });
    const zip = unzipSync(await buildMod(edits, { name: 'Prueba', author: '' }));
    for (const edit of edits.textures.values()) {
      const file = zip[`Prueba/romfs/nativeNX/partial/Prueba/${edit.texture.file}`];
      const entry = (await readArc(new Blob([file]))).find(({ name }) => name === edit.texture.id)!;
      const result = decodeTexture(unpack(entry));
      expect(readTextureInfo(unpack(entry))).toEqual(readTextureInfo(unpack(edit.texture.entry)));
      expect(colorError(result, bake(edit))).toBeLessThan(8);
      expect(alphaOf(result)).toEqual(alphaOf(edit.texture.picture));
    }
  });

  it.each(CATEGORIES)('$name: la forma cambiada se escribe y se vuelve a leer', async ({ id: category }) => {
    const items = catalog.filter((item) => item.category === category);
    const { models } = await loadItem(items[items.length >> 1], openArc);
    for (const model of models) {
      const file = unpack(model.entry);
      expect(reshapeModel(file, (mesh) => ({ ...mesh, hidden: new Uint8Array(mesh.positions.length / 3) }))).toEqual(file);

      const last = anatomyOf(model).pieces.length - 1;
      const shape: Shape = {
        whole: { size: 80, length: 100, width: -50, depth: 20, volume: 60 },
        pieces: new Map([[0, { ...NO_STRETCH, length: 60 }]]),
        hidden: new Set(last ? [last] : []),
      };
      const written = writeShape(file, model, shape);
      expect(written).toHaveLength(file.length);
      const step = openModel(written).extent / 32767;
      const { meshes } = readModel(written);
      bendModel(model, shape).forEach(({ positions, triangles }, m) => {
        const errors = [...new Set(triangles)].flatMap((v) =>
          [0, 1, 2].map((axis) => Math.abs(meshes[m].positions[v * 3 + axis] - positions[v * 3 + axis])),
        );
        expect(Math.max(0, ...errors)).toBeLessThan(step);
        const seen = new Set(meshes[m].triangles);
        expect([...new Set(triangles)].every((v) => seen.has(v))).toBe(true);
      });
    }
  });

  it('los tonos de armadura son los del menú', async () => {
    const table = (await openArc('loc/arc/resident.arc'))!.find(({ name }) => name === 'table\\equipBaseColorData')!;
    expect(readColors(unpack(table)).slice(0, 13)).toEqual(['#ffffff', ...PIGMENTS.map(({ color }) => color)]);
  });

  it.each([
    ['386', 'm', '#60dad4', 'helm body arm wst leg'],
    ['131', 'f', '#a33633', 'helm body arm wst leg'],
    // Obituario para él y Mariposa para ella: el mismo modelo, con un color cada uno.
    ['122', 'm', '#f5c8aa', 'helm body arm wst leg'],
    ['122', 'f', '#f5a009', 'helm body arm wst leg'],
    ['745', 'm', '#ffffff', ''],
  ])('armadura %s %s: sale teñida de %s en «%s»', async (model, body, color, parts) => {
    const item = catalog.find(({ id }) => id === `armor/${model}`)!;
    const { tinted } = await loadItem(item, openArc, ({ sex }) => sex === body);
    expect(item.pigment[body as Sex]).toBe(color);
    expect(tinted.map(({ part }) => part).join(' ')).toBe(parts);
  });

  it('sin pigmento, el archivo de materiales solo pierde la orden de teñir', async () => {
    const { tinted, ...loaded } = await loadItem(catalog.find(({ id }) => id === 'armor/386')!, openArc);
    const item = { id: 'armor/386', title: 'Rathalos X', category: 'armor', palette: [] };
    const edits = applyAction(NO_EDITS, { type: 'tint', item, files: tinted, isTinted: false });
    const zip = unzipSync(await buildMod(edits, { name: 'Prueba', author: '' }));
    expect(loaded.models.length).toBeGreaterThanOrEqual(tinted.length);
    expect(Object.keys(zip)).toHaveLength(1 + tinted.length);
    for (const { id, file, entry } of tinted) {
      const [written] = await readArc(new Blob([zip[`Prueba/romfs/nativeNX/partial/Prueba/${file}`]]));
      const [before, after] = [unpack(entry), unpack(written)];
      expect([written.name, written.type, written.sizeAndFlags]).toEqual([id, entry.type, entry.sizeAndFlags]);
      const differences = [...before.keys()].filter((at) => before[at] !== after[at]);
      expect(differences.length).toBe([...readMaterials(before).values()].filter(({ tinted: isTinted }) => isTinted).length);
      expect(differences.every((at) => (before[at] ^ after[at]) === 0x20)).toBe(true);
      expect([...readMaterials(after).values()].some(({ tinted: isTinted }) => isTinted)).toBe(false);
    }
  });
});
