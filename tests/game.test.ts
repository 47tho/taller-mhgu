import { describe, expect, it } from 'vitest';
import { armorTable, colorTable, packGear, weaponTable } from '../src/demo/index.ts';
import { createArc } from '../src/demo/files.ts';
import { swordAndShield } from '../src/demo/gear.ts';
import { ENTRY, readArc, repack, unpack, writeArc } from '../src/formats/arc.ts';
import { createTexts } from '../src/formats/text.ts';
import { loadCatalog, setName } from '../src/game/catalog.ts';
import { findLayout } from '../src/game/layout.ts';
import { listMods, openActiveArc, parseLoadOrder } from '../src/game/mods.ts';
import { factoryPigment, NO_PIGMENT } from '../src/game/pigments.ts';
import { FilesSource } from '../src/game/source.ts';

type Files = Record<string, Uint8Array<ArrayBuffer> | string>;
const source = (files: Files) =>
  new FilesSource('prueba', new Map(Object.entries(files).map(([path, data]) => [path, () => new Blob([data])])));

const NATIVE = 'data/romfs/nativeNX';
const SWORD = 'arc/weapon/w01/001.arc';
const TEXTURE = 'weapon\\w01\\one001\\one001_BM';
const sword = packGear(swordAndShield(), 'weapon\\w01\\one001', 'one001');
/** Un .arc parcial que solo lleva la textura, con un contenido reconocible. */
const partial = (value: number) => createArc([{ name: TEXTURE, type: ENTRY.texture, data: Uint8Array.of(value) }]);

describe('carpeta del juego', () => {
  it.each(['data/romfs/nativeNX/', 'romfs/nativeNX/', 'nativeNX/', ''])('la reconoce en «%s»', async (base) => {
    expect(await findLayout(source({ [`${base}${SWORD}`]: sword }))).toEqual({ base, mods: null });
  });

  it('avisa si la carpeta es otra', async () => {
    expect(await findLayout(source({ 'fotos/vacaciones.jpg': 'x' }))).toBeNull();
  });
});

describe('orden de los mods', () => {
  it('lee load_order.txt', () => {
    const { order, off } = parseLoadOrder('# comentario\r\nPrimero\r\n# off: Apagado \r\n\r\nSegundo\r\n');
    expect(order).toEqual(['Primero', 'Segundo']);
    expect([...off]).toEqual(['Apagado']);
  });

  async function activeTexture(files: Files) {
    const game = source({ [`${NATIVE}/${SWORD}`]: sword, ...files });
    const layout = (await findLayout(game))!;
    const entries = await openActiveArc(game, layout, await listMods(game, layout), SWORD);
    const entry = entries!.find(({ name, type }) => name === TEXTURE && type === ENTRY.texture)!;
    return { mod: entry.mod, value: unpack(entry)[0], entries: entries!.length };
  }

  it('sin mods usa la textura del juego', async () => {
    expect(await activeTexture({})).toMatchObject({ mod: null, entries: 5 });
  });

  it('gana el último de la lista, y los que no salen en ella van después', async () => {
    const files = {
      [`mods/B/romfs/nativeNX/${SWORD}`]: partial(2),
      [`mods/A/romfs/nativeNX/partial/A/${SWORD}`]: partial(1),
    };
    expect(await activeTexture({ ...files, 'mods/load_order.txt': 'B\nA\n' })).toMatchObject({ mod: 'A', value: 1 });
    expect(await activeTexture({ ...files, 'mods/load_order.txt': 'A\nB\n' })).toMatchObject({ mod: 'B', value: 2 });
    expect(await activeTexture({ ...files, 'mods/load_order.txt': 'B\n' })).toMatchObject({ mod: 'A', value: 1 });
  });

  it('se salta los apagados y las carpetas que empiezan por _', async () => {
    const files = {
      'mods/load_order.txt': '# off: Apagado\n',
      [`mods/Apagado/romfs/nativeNX/${SWORD}`]: partial(9),
      [`mods/_guardado/romfs/nativeNX/${SWORD}`]: partial(8),
    };
    expect((await activeTexture(files)).mod).toBeNull();
  });

  it('encuentra romfs aunque el ZIP se haya descomprimido con carpetas de más', async () => {
    const files = { [`mods/X/X-1.0/files/romfs/nativeNX/${SWORD}`]: partial(4) };
    expect(await activeTexture(files)).toMatchObject({ mod: 'X', value: 4 });
  });

  it('no culpa a un mod de lo que deja igual que el juego', async () => {
    const entries = await readArc(new Blob([sword]));
    const copy = writeArc(entries.map((entry) => (entry.type === ENTRY.model ? repack(entry, Uint8Array.of(1)) : entry)));
    expect((await activeTexture({ [`mods/Modelos/romfs/nativeNX/${SWORD}`]: copy })).mod).toBeNull();
  });
});

describe('catálogo', () => {
  it.each([
    [['Casco de Rathalos X', 'Malla de Rathalos X', 'Grebas de Rathalos X'], 'Rathalos X'],
    [['Yelmo del rey', 'Peto del rey'], 'Rey'],
    [['Gafas de sol'], 'Sol'],
    [['Sombrero', 'Camisa'], 'Sombrero'],
  ])('%j → %s', (pieces, name) => {
    expect(setName(pieces)).toBe(name);
  });

  const none = ['(Ninguna)', '', '(Ninguna)', '', '(Ninguna)', ''];
  const piece = (names: string[]) => [...names, '', '', '', '', ''];
  const table = (name: string, data: Uint8Array) => ({ name: `table\\${name}`, type: 1, data });
  const text = (name: string, texts: string[]) => ({ name: `spa\\table\\${name}_spa`, type: ENTRY.text, data: createTexts(name, texts) });
  const files: Files = {
    [`${NATIVE}/arc/weapon/w01/001.arc`]: sword,
    [`${NATIVE}/arc/weapon/w01/002.arc`]: sword,
    [`${NATIVE}/arc/player/com/m/007/helm.arc`]: sword,
    [`${NATIVE}/loc/arc/resident.arc`]: createArc([
      table('weapon01BaseData', weaponTable([[0, 0], [1, 2], [1, 1], [99, 99]])),
      table('armorSeriesData', armorTable([
        { model: 0, blademaster: true, gunner: true },
        { model: 7, blademaster: true, gunner: false, pigments: { m: 2 } },
        { model: 7, blademaster: true, gunner: false, pigments: { m: 1, f: 1 } },
      ])),
      table('equipBaseColorData', colorTable(['#ffffff', '#60dad4', '#a33633'])),
    ]),
    [`${NATIVE}/spa/arc/resident_spa.arc`]: createArc([
      text('weapon01MsgData', [
        ...none,
        'Filo pobre', '', 'Filo noble', '', 'Filo real', '',
        'Daga', '', 'Daga', '', 'Dagón', '',
        'Sin archivo', '', 'Sin archivo', '', 'Sin archivo', '',
      ]),
      text('armorSeriesData', [
        ...piece(['(Ninguna)', '(Ninguna)', '(Ninguna)', '(Ninguna)', '(Ninguna)']),
        ...piece(['Yelmo de Kirin', 'Peto de Kirin', 'Brazos de Kirin', 'Falda de Kirin', 'Botas de Kirin']),
        ...piece(['Yelmo de Kirin S', 'Peto de Kirin S', 'Brazos de Kirin S', 'Falda de Kirin S', 'Botas de Kirin S']),
      ]),
    ]),
  };

  it('junta nombres, modelos y archivos', async () => {
    const game = source(files);
    const items = await loadCatalog(game, (await findLayout(game))!);
    expect(items.map(({ id, title, otherNames }) => [id, title, otherNames])).toEqual([
      ['w01/001', 'Filo pobre', ['Filo noble', 'Filo real', 'Daga', 'Dagón']],
      ['w01/002', 'Filo real', ['Filo noble', 'Filo pobre']],
      ['armor/007', 'Kirin (espadachín)', ['Kirin S']],
    ]);
  });

  it('sabe de qué color sale cada armadura, en hombre y en mujer', async () => {
    const game = source(files);
    const [sword, , armor] = await loadCatalog(game, (await findLayout(game))!);
    expect(armor.pigment).toEqual({ m: '#a33633', f: '#60dad4' });
    expect(sword.pigment).toEqual({});
    expect([factoryPigment(armor, 'f'), factoryPigment(sword, null)]).toEqual(['#60dad4', NO_PIGMENT]);
  });

  it('se puede buscar sin tildes y por el nombre de una pieza', async () => {
    const game = source(files);
    const items = await loadCatalog(game, (await findLayout(game))!);
    expect(items.filter((item) => item.search.includes('dagon'))).toHaveLength(1);
    expect(items.filter((item) => item.search.includes('falda de kirin'))).toHaveLength(1);
  });
});
