import { describe, expect, it } from 'vitest';
import { createArc, createMaterials, createModel } from '../src/demo/files.ts';
import { ENTRY, readArc, repack, unpack, writeArc } from '../src/formats/arc.ts';
import { floatToHalf, halfToFloat, jamCrc, viewOf } from '../src/formats/bytes.ts';
import { findMaterial, readMaterials, withoutTint } from '../src/formats/materials.ts';
import { readModel } from '../src/formats/model.ts';
import { tile, tiledSize, untile } from '../src/formats/swizzle.ts';
import { createTexts, readTexts } from '../src/formats/text.ts';
import { createTexture, decodeTexture, encodeTexture, readTextureInfo } from '../src/formats/texture.ts';
import { alphaOf, colorError, sample } from './helpers.ts';

const bytes = (...values: number[]) => Uint8Array.from(values);

describe('archivos .arc', () => {
  const file = createArc([
    { name: 'weapon\\w01\\uno', type: ENTRY.model, data: bytes(1, 2, 3) },
    { name: 'weapon\\w01\\uno', type: ENTRY.texture, data: bytes(4, 5) },
  ]);

  it('devuelve lo mismo que se guardó', async () => {
    const entries = await readArc(new Blob([file]));
    expect(entries.map((entry) => [entry.name, entry.type])).toEqual([
      ['weapon\\w01\\uno', ENTRY.model],
      ['weapon\\w01\\uno', ENTRY.texture],
    ]);
    expect(entries.map(unpack)).toEqual([bytes(1, 2, 3), bytes(4, 5)]);
  });

  it('empieza los datos en 0x8000, como los del juego', () => {
    expect(viewOf(file).getUint32(12 + 76, true)).toBe(0x8000);
  });

  it('conserva las marcas del motor al cambiar los datos', async () => {
    const [entry] = await readArc(new Blob([file]));
    const changed = repack({ ...entry, sizeAndFlags: 0x40000003 }, new Uint8Array(300));
    expect(changed.sizeAndFlags).toBe(0x40000000 + 300);
    expect(unpack(changed)).toHaveLength(300);
  });

  it('lee solo lo que se le pide', async () => {
    const entries = await readArc(new Blob([file]), (_, type) => type === ENTRY.texture);
    expect(entries).toHaveLength(1);
  });

  it('explica qué pasa si el archivo no vale', async () => {
    await expect(readArc(new Blob(['hola, esto es un texto']))).rejects.toThrow('No es un archivo .arc');
    await expect(readArc(new Blob([file.slice(0, 100)]))).rejects.toThrow('cortado');
    await expect(readArc(new Blob([file.slice(0, 0x8000 + 2)]))).rejects.toThrow('cortado');
    const other = file.slice();
    other[4] = 7;
    await expect(readArc(new Blob([other]))).rejects.toThrow('versión 7');
  });

  it('rechaza nombres que no caben', () => {
    expect(() => writeArc([repack({ name: 'x'.repeat(64), type: 1, sizeAndFlags: 0 }, bytes(1))])).toThrow('no cabe');
  });
});

describe('texturas', () => {
  it.each([
    [64, 64],
    [256, 128],
    [12, 36],
    [4, 4],
  ])('deshace y rehace las baldosas de la Switch (%i×%i)', (rowBytes, rows) => {
    const linear = Uint8Array.from({ length: rowBytes * rows }, (_, i) => (i * 7) & 255);
    const tiled = new Uint8Array(tiledSize(rowBytes, rows));
    tile(linear, rowBytes, rows, tiled);
    expect(untile(tiled, rowBytes, rows)).toEqual(linear);
  });

  it.each([
    ['RGBA', 7, 0.01],
    ['BC1', 19, 2],
    ['BC3', 23, 2],
  ])('guarda una imagen en %s casi sin pérdida', (_, format, limit) => {
    const picture = sample(64, 128);
    const texture = createTexture(picture, format);
    expect(readTextureInfo(texture)).toEqual({ width: 64, height: 128, mips: 8, format });
    expect(colorError(decodeTexture(texture), picture)).toBeLessThan(limit);
  });

  it('cambia el color sin tocar la transparencia ni el tamaño', () => {
    const original = createTexture(sample(64, 64), 23);
    // Transparencia distinta en cada bloque: el juego guarda ahí el brillo.
    for (let at = 20 + 4 * 7, i = 0; at < original.length; at += 16, i++) original[at] = original[at + 1] = i & 255;
    const before = decodeTexture(original);
    const green = { ...before, data: before.data.map((value, i) => (i % 4 === 1 ? 220 : i % 4 === 3 ? 0 : value)) };

    const after = encodeTexture(original, green);
    expect(after).toHaveLength(original.length);
    expect(alphaOf(decodeTexture(after))).toEqual(alphaOf(before));
    expect(colorError(decodeTexture(after), green)).toBeLessThan(3);
  });

  it('no acepta una imagen de otro tamaño', () => {
    expect(() => encodeTexture(createTexture(sample(64, 64), 23), sample(32, 64))).toThrow('debe medir 64×64');
  });
});

describe('modelos y materiales', () => {
  const square = {
    material: 0,
    positions: [-10, 0, 5, 10, 0, 5, -10, 40, 5, 10, 40, 5],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 1, 1, 1, 0, 0, 1, 0],
    strips: [[0, 1, 2, 3]],
  };

  it('coloca los vértices en su sitio y a su escala', () => {
    const { meshes } = readModel(createModel(['mat_a'], [square]));
    expect(meshes).toHaveLength(1);
    meshes[0].positions.forEach((value, i) => expect(value).toBeCloseTo(square.positions[i], 2));
    expect([...meshes[0].uvs]).toEqual(square.uvs);
  });

  it('convierte las tiras en triángulos que miran al mismo lado', () => {
    const { meshes } = readModel(createModel(['mat_a'], [square]));
    expect([...meshes[0].triangles]).toEqual([0, 1, 2, 2, 1, 3]);
  });

  it('se salta las mallas que el juego no dibuja', () => {
    expect(readModel(createModel(['mat_a'], [square, { ...square, drawn: false }])).meshes).toHaveLength(1);
  });

  it('encuentra la textura de cada material por su nombre', () => {
    const materials = readMaterials(
      createMaterials([
        { name: 'mat_a', texture: 'weapon\\a_BM' },
        { name: 'mat_b', texture: 'weapon\\b_BM', cutoff: 51 },
      ]),
    );
    expect(findMaterial(materials, 'mat_a')).toEqual({ texture: 'weapon\\a_BM', blend: 'solid', cutoff: 0, tinted: false });
    expect(findMaterial(materials, 'mat_b')).toEqual({ texture: 'weapon\\b_BM', blend: 'cutout', cutoff: 0.2, tinted: false });
    expect(findMaterial(materials, 'otro')).toBeUndefined();
  });

  it('quita la orden de teñir y no toca nada más', () => {
    const list = [
      { name: 'tela', texture: 'player\\a_BM', tinted: true },
      { name: 'metal', texture: 'player\\a_BM' },
    ];
    const file = createMaterials(list);
    expect(findMaterial(readMaterials(file), 'tela')).toMatchObject({ tinted: true, texture: 'player\\a_BM' });
    expect(findMaterial(readMaterials(file), 'metal')?.tinted).toBe(false);
    expect(withoutTint(file)).toEqual(createMaterials(list.map((material) => ({ ...material, tinted: false }))));
    expect(file).toEqual(createMaterials(list));
  });
});

describe('piezas sueltas', () => {
  it('lee los textos con tildes', () => {
    const texts = ['Hacha de Murkham', 'Cañón mariquita', ''];
    expect(readTexts(createTexts('armas', texts))).toEqual(texts);
  });

  it.each([0, 1, -0.5, 0.333, 12.75, 0.00002])('pasa %d a medio flotante y vuelve', (value) => {
    expect(halfToFloat(floatToHalf(value))).toBeCloseTo(value, 3);
  });

  it('calcula el JAMCRC con el que el juego nombra sus clases', () => {
    // «rTexture» es el nombre de la clase de las texturas; el juego usa sus 31 bits bajos.
    expect(jamCrc('rTexture') & 0x7fffffff).toBe(ENTRY.texture);
    expect(jamCrc('rModel') & 0x7fffffff).toBe(ENTRY.model);
  });
});
