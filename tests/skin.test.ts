import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createDemo } from '../src/demo/index.ts';
import { ENTRY, readArc, unpack } from '../src/formats/arc.ts';
import type { Picture } from '../src/formats/bytes.ts';
import { decodeTexture, readTextureInfo } from '../src/formats/texture.ts';
import { loadCatalog, type CatalogItem } from '../src/game/catalog.ts';
import { loadItem, type LoadedItem, type OpenArc } from '../src/game/item.ts';
import { findLayout } from '../src/game/layout.ts';
import { listMods, openActiveArc } from '../src/game/mods.ts';
import { FilesSource, type GameSource } from '../src/game/source.ts';
import { bake } from '../src/skin/bake.ts';
import { changedTone, NO_CHANGE, Recolorer, toneFor } from '../src/skin/color.ts';
import { applyAction, EMPTY_HISTORY, historyReducer, isEmpty, NO_EDITS, type EditedItem, type Edits } from '../src/skin/edits.ts';
import { buildMod, folderName } from '../src/skin/export.ts';
import { hexToHsl, hslToHex } from '../src/skin/hsl.ts';
import { fromHex, toHex } from '../src/skin/lab.ts';
import { colorName } from '../src/skin/names.ts';
import { findPalette, nearestTone, type Tone } from '../src/skin/palette.ts';
import { editedItems, summarize, untintedParts } from '../src/skin/summary.ts';
import { alphaOf, colorError, sample } from './helpers.ts';

const tone = (hex: string, share: number): Tone => ({ center: fromHex(hex), color: fromHex(hex), hex, share });

/** Mitad izquierda roja y mitad derecha gris, con luces y sombras. */
function twoTones(): Picture {
  const data = new Uint8ClampedArray(32 * 16 * 4);
  for (let i = 0; i < 32 * 16; i++) {
    const light = 0.4 + (0.6 * Math.floor(i / 32)) / 16;
    const color = i % 32 < 16 ? [200, 40, 30] : [170, 170, 170];
    data.set([...color.map((value) => value * light), 90 + (i % 50)], i * 4);
  }
  return { width: 32, height: 16, data };
}
const pixel = ({ width, data }: Picture, x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
const TWO = [tone('#c8281e', 0.5), tone('#aaaaaa', 0.5)];

describe('colores', () => {
  const colors = Array.from({ length: 4000 }, (_, i) => `#${((i * 4_194_301) % 0x1000000).toString(16).padStart(6, '0')}`);

  it('va y vuelve entre #rrggbb y OKLab', () => {
    for (const hex of colors) expect(toHex(fromHex(hex))).toBe(hex);
  });

  it('va y vuelve entre #rrggbb y los controles de tono, saturación y claridad', () => {
    for (const hex of colors) expect(hslToHex(hexToHsl(hex))).toBe(hex);
  });

  it.each([
    ['#000000', 'negro'],
    ['#ffffff', 'blanco'],
    ['#8a8a8a', 'gris'],
    ['#c8281e', 'rojo'],
    ['#2f6fe0', 'azul'],
    ['#1f8a3b', 'verde'],
    ['#6b4326', 'marrón'],
    ['#a0743a', 'marrón'],
    ['#e08020', 'naranja'],
    ['#f2d21b', 'amarillo claro'],
    ['#2a1040', 'morado oscuro'],
  ])('%s se llama «%s»', (hex, name) => {
    expect(colorName(fromHex(hex))).toBe(name);
  });
});

describe('cambiar colores', () => {
  const picture = twoTones();
  const recolorer = new Recolorer(picture, TWO);

  it('sin cambios deja la imagen idéntica', () => {
    expect(recolorer.apply(NO_CHANGE).data).toEqual(picture.data);
  });

  it('cambia un tono y no toca el otro', () => {
    const blue = recolorer.apply({ ...NO_CHANGE, tones: { 0: fromHex('#1e50c8') } });
    const [r, , b] = pixel(blue, 4, 15);
    expect(b).toBeGreaterThan(r + 80);
    expect(pixel(blue, 24, 15)).toEqual(pixel(picture, 24, 15));
  });

  it('conserva las luces y las sombras', () => {
    const blue = recolorer.apply({ ...NO_CHANGE, tones: { 0: fromHex('#1e50c8') } });
    const lights = Array.from({ length: 16 }, (_, y) => pixel(blue, 4, y)[2]);
    expect(lights).toEqual([...lights].sort((a, b) => a - b));
    expect(lights.at(-1)! - lights[0]).toBeGreaterThan(60);
  });

  it('no toca la transparencia, que en el juego es el brillo', () => {
    const changed = recolorer.apply({ ...NO_CHANGE, tones: { 1: fromHex('#00ff00') }, hue: 90, contrast: 40 });
    expect(alphaOf(changed)).toEqual(alphaOf(picture));
  });

  it('girar el tono 360 grados en dos mitades vuelve al principio', () => {
    const half = recolorer.apply({ ...NO_CHANGE, hue: 180 });
    const back = new Recolorer(half, []).apply({ ...NO_CHANGE, hue: 180 });
    // Algunos colores girados no caben en una pantalla y se recortan: de ahí el margen.
    expect(colorError(back, picture)).toBeLessThan(14);
  });

  it('enseña en la muestra el mismo color que aplica', () => {
    const change = { ...NO_CHANGE, tones: { 0: fromHex('#1e50c8') }, light: -20 };
    const flat: Picture = { width: 1, height: 1, data: new Uint8ClampedArray([200, 40, 30, 255]) };
    const [r, g, b] = pixel(new Recolorer(flat, TWO).apply(change), 0, 0);
    const shown = fromHex(toHex(changedTone(TWO[0], 0, change)));
    const applied = fromHex(`#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`);
    shown.forEach((value, i) => expect(applied[i]).toBeCloseTo(value, 1));
  });

  it('el color elegido es el que se ve, aunque haya ajustes generales', () => {
    const change = { ...NO_CHANGE, hue: 140, saturation: 30, light: -15 };
    const tones = { 0: toneFor(fromHex('#18c452'), change) };
    expect(toHex(changedTone(TWO[0], 0, { ...change, tones }))).toBe('#18c452');
  });
});

async function demoItem(id: string): Promise<CatalogItem> {
  const demo = createDemo();
  return (await loadCatalog(demo, (await findLayout(demo))!)).find((candidate) => candidate.id === id)!;
}

async function openDemo(id: string): Promise<{ loaded: LoadedItem; item: EditedItem }> {
  const demo = createDemo();
  const layout = (await findLayout(demo))!;
  const entry = await demoItem(id);
  const loaded = await loadItem(entry, (path) => openActiveArc(demo, layout, [], path));
  const palette = findPalette(loaded.models.flatMap((model) => model.meshes));
  return { loaded, item: { id, title: entry.title, category: entry.category, palette } };
}

describe('paleta', () => {
  it('encuentra los colores de la espada de ejemplo', async () => {
    const { item } = await openDemo('w01/001');
    expect(item.palette.length).toBeGreaterThanOrEqual(3);
    expect(item.palette.length).toBeLessThanOrEqual(5);
    expect(item.palette.map(({ color }) => colorName(color)).some((name) => name.startsWith('rojo'))).toBe(true);
    expect(item.palette.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(1);
  });

  it('sale siempre igual', async () => {
    const [a, b] = [await openDemo('w02/001'), await openDemo('w02/001')];
    expect(a.item.palette).toEqual(b.item.palette);
  });

  it('sabe de qué tono es un punto en el que se hace clic', () => {
    expect(nearestTone(TWO, 90, 20, 16)).toBe(0);
    expect(nearestTone(TWO, 120, 124, 122)).toBe(1);
    expect(nearestTone([], 0, 0, 0)).toBeNull();
  });
});

describe('cambios de la persona', () => {
  it('guarda solo lo que cambia, y al volver a cero lo olvida', async () => {
    const { loaded, item } = await openDemo('w01/001');
    const textures = loaded.textures;
    let edits = applyAction(NO_EDITS, { type: 'tone', item, textures, tone: 0, color: '#112233' });
    edits = applyAction(edits, { type: 'adjust', item, textures, values: { hue: 20 } });
    expect(edits.textures.get(textures[0].id)?.change).toEqual({ ...NO_CHANGE, tones: { 0: fromHex('#112233') }, hue: 20 });
    edits = applyAction(edits, { type: 'tone', item, textures, tone: 0, color: null });
    edits = applyAction(edits, { type: 'adjust', item, textures, values: { hue: 0 } });
    expect(isEmpty(edits)).toBe(true);
  });

  it('al poner un dibujo propio empieza de cero con los colores', async () => {
    const { loaded, item } = await openDemo('w01/001');
    const [texture] = loaded.textures;
    const image = { fileName: 'yo.png', picture: sample(256, 256) };
    let edits = applyAction(NO_EDITS, { type: 'adjust', item, textures: [texture], values: { hue: 90 } });
    edits = applyAction(edits, { type: 'image', item, texture, image });
    expect(bake(edits.textures.get(texture.id)!).data).toEqual(image.picture.data);
    expect(summarize(edits, [texture])).toMatchObject({ isChanged: true, hasOnlyImages: true, change: NO_CHANGE });
  });

  it('avisa cuando las piezas tienen cambios distintos', async () => {
    const { loaded, item } = await openDemo('armor/001');
    const helmet = loaded.textures.filter(({ part }) => part === 'helm');
    const edits = applyAction(NO_EDITS, { type: 'adjust', item, textures: helmet, values: { hue: 90 } });
    expect(summarize(edits, helmet).isMixed).toBe(false);
    expect(summarize(edits, loaded.textures)).toMatchObject({ isMixed: true, change: { hue: 90 } });
    expect(editedItems(edits)).toEqual([item]);
  });

  it('deshace y rehace, y junta en un paso lo que se arrastra seguido', async () => {
    const { loaded, item } = await openDemo('w01/001');
    const move = (hue: number, time: number) =>
      ({ type: 'edit', time, action: { type: 'adjust', item, textures: loaded.textures, values: { hue } } }) as const;
    const hueOf = (edits: Edits) => edits.textures.get(loaded.textures[0].id)?.change.hue ?? 0;
    let history = [move(10, 0), move(20, 100), move(30, 200), move(80, 5000)].reduce(historyReducer, EMPTY_HISTORY);
    expect(hueOf(history.present)).toBe(80);
    history = historyReducer(history, { type: 'undo' });
    expect(hueOf(history.present)).toBe(30);
    history = historyReducer(history, { type: 'undo' });
    expect(hueOf(history.present)).toBe(0);
    expect(historyReducer(history, { type: 'undo' })).toBe(history);
    history = historyReducer(history, { type: 'redo' });
    expect(hueOf(history.present)).toBe(30);
  });
});

/** «Instala» el mod en la carpeta mods del ejemplo y devuelve cómo ve el juego cada archivo desde entonces. */
async function install(zip: Record<string, Uint8Array<ArrayBuffer>>): Promise<OpenArc> {
  const demo = createDemo();
  const files = Object.entries(zip).map(([path, data]) => [`mods/${path}`, () => new Blob([data])] as const);
  const mod = new FilesSource('con mod', new Map(files));
  const both: GameSource = {
    label: 'los dos',
    open: async (path) => (await mod.open(path)) ?? demo.open(path),
    list: async (path) => [...(await mod.list(path)), ...(await demo.list(path))],
  };
  const layout = (await findLayout(both))!;
  const mods = await listMods(both, layout);
  return (path) => openActiveArc(both, layout, mods, path);
}

describe('pigmento', () => {
  it('sabe qué partes de la armadura tiñe el juego', async () => {
    const { loaded } = await openDemo('armor/001');
    expect(loaded.tinted.map(({ part, sex }) => `${sex} ${part}`)).toEqual(['m body', 'm wst', 'f body', 'f wst']);
    for (const { id: name, meshes } of loaded.models) {
      expect(meshes.some((mesh) => mesh.tinted)).toBe(loaded.tinted.some(({ id }) => id === name));
    }
  });

  it('no teñir es un cambio más: cuenta, se quita y se deshace', async () => {
    const { loaded, item } = await openDemo('armor/001');
    const body = loaded.tinted.filter(({ part }) => part === 'body');
    const off = applyAction(NO_EDITS, { type: 'tint', item, files: loaded.tinted, isTinted: false });
    expect(editedItems(off)).toEqual([item]);
    expect(untintedParts(off, item.id)).toEqual(['Pecho', 'Cintura']);
    expect(summarize(off, loaded.textures)).toMatchObject({ isChanged: false, isMixed: false });

    const onlyWaist = applyAction(off, { type: 'tint', item, files: body, isTinted: true });
    expect(untintedParts(onlyWaist, item.id)).toEqual(['Cintura']);
    expect(untintedParts(applyAction(off, { type: 'reset', ids: body.map(({ id }) => id) }), item.id)).toEqual(['Cintura']);
    expect(isEmpty(applyAction(off, { type: 'remove-item', itemId: item.id }))).toBe(true);

    const action = { type: 'tint', item, files: loaded.tinted, isTinted: false } as const;
    const history = historyReducer(EMPTY_HISTORY, { type: 'edit', action, time: 0 });
    expect(isEmpty(historyReducer(history, { type: 'undo' }).present)).toBe(true);
  });

  it('cambiar un color no toca lo que no se tiñe, ni al revés', async () => {
    const { loaded, item } = await openDemo('armor/001');
    const off = applyAction(NO_EDITS, { type: 'tint', item, files: loaded.tinted, isTinted: false });
    const both = applyAction(off, { type: 'adjust', item, textures: loaded.textures, values: { hue: 90 } });
    expect(both.untinted).toBe(off.untinted);
    expect(both.textures.size).toBe(loaded.textures.length);
    expect(applyAction(both, { type: 'tint', item, files: loaded.tinted, isTinted: true }).textures).toBe(both.textures);
  });

  it('en el mod viaja junto a la textura, y el juego deja de teñir', async () => {
    const { loaded, item } = await openDemo('armor/001');
    const skirt = loaded.textures.filter(({ part, sex }) => part === 'wst' && sex === 'm');
    let edits = applyAction(NO_EDITS, { type: 'tint', item, files: loaded.tinted, isTinted: false });
    edits = applyAction(edits, { type: 'tone', item, textures: skirt, tone: 0, color: '#1e50c8' });
    const zip = unzipSync(await buildMod(edits, { name: 'Lisa', author: '' }));

    const inside = 'Lisa/romfs/nativeNX/partial/Lisa/arc/player/com';
    const names = (await readArc(new Blob([zip[`${inside}/m/001/wst.arc`]]))).map(({ name, type }) => [name, type]);
    expect(names).toEqual([[skirt[0].id, ENTRY.texture], ['player\\mod\\m\\pl001\\wst', ENTRY.material]]);
    expect(Object.keys(zip)).toHaveLength(5);

    const now = await loadItem(await demoItem('armor/001'), await install(zip));
    expect(now.tinted).toEqual([]);
    expect(now.models.flatMap(({ meshes }) => meshes)).toHaveLength(loaded.models.flatMap(({ meshes }) => meshes).length);
    const readme = new TextDecoder().decode(zip['Lisa/LEEME.txt']);
    expect(readme).toContain('Aprendiz (sin pigmento: pecho, cintura)');
  });
});

describe('mod', () => {
  it.each([
    ['Espada de fuego', 'Espada de fuego'],
    ['  _Ñandú: rojo/azul? ', 'Nandu rojoazul'],
    ['***', 'Mi skin'],
    ['..', 'Mi skin'],
  ])('«%s» da la carpeta «%s»', (name, folder) => {
    expect(folderName(name)).toBe(folder);
  });

  it('el juego lo combina con lo suyo y enseña la textura nueva', async () => {
    const { loaded, item } = await openDemo('w01/001');
    const [texture] = loaded.textures;
    const edits = applyAction(NO_EDITS, { type: 'tone', item, textures: [texture], tone: 0, color: '#1e50c8' });
    const zip = unzipSync(await buildMod(edits, { name: 'Azul', author: 'Yo' }));

    const inside = 'Azul/romfs/nativeNX/partial/Azul/arc/weapon/w01/001.arc';
    expect(Object.keys(zip).sort()).toEqual(['Azul/LEEME.txt', inside].sort());
    const entries = await readArc(new Blob([zip[inside]]));
    expect(entries.map(({ name, type }) => [name, type])).toEqual([[texture.id, ENTRY.texture]]);
    expect(entries[0].sizeAndFlags).toBe(texture.entry.sizeAndFlags);
    expect(readTextureInfo(unpack(entries[0]))).toEqual(readTextureInfo(unpack(texture.entry)));

    const active = await (await install(zip))(texture.file);
    const now = active!.find(({ name, type }) => name === texture.id && type === ENTRY.texture)!;
    expect(now.mod).toBe('Azul');
    expect(colorError(decodeTexture(unpack(now)), bake(edits.textures.get(texture.id)!))).toBeLessThan(3);
    expect(active).toHaveLength(5);
  });

  it('avisa de quién son las texturas de partida', async () => {
    const { loaded, item } = await openDemo('w01/001');
    const borrowed = { ...loaded.textures[0], mod: 'Pack HD' };
    const edits = applyAction(NO_EDITS, { type: 'adjust', item, textures: [borrowed], values: { light: 10 } });
    const zip = unzipSync(await buildMod(edits, { name: 'X', author: '' }));
    const readme = new TextDecoder().decode(zip['X/LEEME.txt']);
    expect(readme).toContain('Hecho a partir de los archivos de: Pack HD');
    expect(readme).toContain('Espada de prácticas');
  });
});
