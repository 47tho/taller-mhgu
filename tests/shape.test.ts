import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createDemo } from '../src/demo/index.ts';
import { createModel } from '../src/demo/files.ts';
import { readArc, unpack } from '../src/formats/arc.ts';
import { viewOf } from '../src/formats/bytes.ts';
import { readModel } from '../src/formats/model.ts';
import { reshapeModel, type NewShape } from '../src/formats/reshape.ts';
import { loadCatalog } from '../src/game/catalog.ts';
import { loadItem, type ItemModel } from '../src/game/item.ts';
import { findLayout } from '../src/game/layout.ts';
import { openActiveArc } from '../src/game/mods.ts';
import { anatomyOf } from '../src/skin/anatomy.ts';
import { applyAction, EMPTY_HISTORY, historyReducer, isEmpty, NO_EDITS, type EditAction, type EditedItem, type HistoryAction } from '../src/skin/edits.ts';
import { buildMod } from '../src/skin/export.ts';
import { bendModel, NO_SHAPE, NO_STRETCH, writeShape, type Shape } from '../src/skin/shape.ts';
import { editedItems, isReshaped } from '../src/skin/summary.ts';

const square = {
  material: 0,
  positions: [-10, 0, 5, 10, 0, 5, -10, 40, 5, 10, 40, 5],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 1, 1, 1, 0, 0, 1, 0],
  strips: [[0, 1, 2, 3]],
};
const keep = (mesh: { positions: Float32Array; normals: Float32Array | null }): NewShape => ({
  positions: mesh.positions,
  normals: mesh.normals,
  hidden: new Uint8Array(mesh.positions.length / 3),
});

function expectClose(actual: Float32Array, expected: ArrayLike<number>, digits = 1): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], digits));
}

describe('escribir un modelo', () => {
  it('sin cambios, el archivo queda idéntico', () => {
    const file = createModel(['mat_a'], [square, { ...square, drawn: false }]);
    expect(reshapeModel(file, keep)).toEqual(file);
  });

  it('puede crecer más allá de la caja original, y no toca el archivo de partida', () => {
    const file = createModel(['mat_a'], [square]);
    const copy = file.slice();
    const big = reshapeModel(file, (mesh) => ({ ...keep(mesh), positions: mesh.positions.map((value) => value * 7 - 30) }));
    expect(file).toEqual(copy);
    expect(big).toHaveLength(file.length);
    expectClose(readModel(big).meshes[0].positions, square.positions.map((value) => value * 7 - 30));
    // La esfera que lo envuelve crece con él: si no, desaparecería en los bordes de la pantalla.
    expect(viewOf(big).getFloat32(76, true)).toBeGreaterThan(200);
  });

  it('esconde una pieza de una tira y deja la otra mirando al mismo lado', () => {
    // Dos cuadrados cosidos con triángulos aplastados, como los guarda el juego.
    const other = square.positions.map((value, i) => (i % 3 === 0 ? value + 50 : value));
    const both = {
      ...square,
      positions: [...square.positions, ...other],
      normals: [...square.normals, ...square.normals],
      uvs: [...square.uvs, ...square.uvs],
      strips: [[0, 1, 2, 3, 3, 4, 4, 5, 6, 7]],
    };
    const file = createModel(['mat_a'], [both]);
    const all = [...readModel(file).meshes[0].triangles];
    const facesOf = (list: number[]) => {
      const faces = [];
      for (let t = 0; t < list.length; t += 3) {
        const face = list.slice(t, t + 3);
        const first = face.indexOf(Math.min(...face));
        if (new Set(face).size === 3) faces.push([...face.slice(first), ...face.slice(0, first)].join());
      }
      return faces.sort();
    };
    for (const isHidden of [(v: number) => v < 4, (v: number) => v >= 4]) {
      const out = reshapeModel(file, (mesh) => ({ ...keep(mesh), hidden: Uint8Array.from({ length: 8 }, (_, v) => Number(isHidden(v))) }));
      const wanted = facesOf(all).filter((face) => face.split(',').every((v) => !isHidden(Number(v))));
      expect(facesOf([...readModel(out).meshes[0].triangles])).toEqual(wanted);
      expect(wanted).toHaveLength(2);
    }
  });
});

async function openDemo(id: string): Promise<{ models: ItemModel[]; item: EditedItem }> {
  const demo = createDemo();
  const layout = (await findLayout(demo))!;
  const entry = (await loadCatalog(demo, layout)).find((candidate) => candidate.id === id)!;
  const { models } = await loadItem(entry, (path) => openActiveArc(demo, layout, [], path));
  return { models, item: { id, title: entry.title, category: entry.category, palette: [] } };
}

const boundsOf = (lists: { positions: Float32Array; triangles: Uint32Array }[], axis: number): [number, number] => {
  const values = lists.flatMap(({ positions, triangles }) => [...triangles].map((v) => positions[v * 3 + axis]));
  return [Math.min(...values), Math.max(...values)];
};

describe('piezas y formas', () => {
  it('separa la espada en sus piezas, de mayor a menor', async () => {
    const [sword] = (await openDemo('w01/001')).models;
    const { pieces, axes } = anatomyOf(sword);
    expect(pieces).toHaveLength(4);
    expect(pieces.map(({ area }) => area)).toEqual(pieces.map(({ area }) => area).sort((a, b) => b - a));
    expect(axes).toEqual([2, 0, 1]);
  });

  it('encuentra la pareja de cada pieza de la armadura', async () => {
    const { models } = await openDemo('armor/001');
    const arm = anatomyOf(models.find(({ part }) => part === 'arm')!);
    expect(arm.pieces.every(({ twin }, i) => twin !== null && arm.pieces[twin].twin === i)).toBe(true);
    const helm = anatomyOf(models.find(({ part }) => part === 'helm')!);
    expect(helm.pieces.map(({ twin }) => twin)).toEqual([null]);
  });

  it('la hoja se alarga desde la guarda, sin mover lo demás', async () => {
    const [sword] = (await openDemo('w01/001')).models;
    const { pieces, pieceOf } = anatomyOf(sword);
    const blade = 0;
    const shape: Shape = { ...NO_SHAPE, pieces: new Map([[blade, { ...NO_STRETCH, length: 100 }]]) };
    const [bent] = bendModel(sword, shape);
    const [low, high] = [pieces[blade].min[2], pieces[blade].max[2]];
    expect(boundsOf([bent], 2)[1]).toBeCloseTo(low + 2 * (high - low), 2);
    pieceOf[0].forEach((piece, v) => {
      if (piece !== blade) expect(bent.positions[v * 3 + 2]).toBe(sword.meshes[0].positions[v * 3 + 2]);
    });
  });

  it('el volumen no abre grietas: los vértices que estaban juntos siguen juntos', async () => {
    for (const model of (await openDemo('armor/001')).models) {
      const bent = bendModel(model, { ...NO_SHAPE, whole: { ...NO_STRETCH, volume: 100, size: 40 } });
      const places = new Map<string, string>();
      model.meshes.forEach(({ positions }, m) => {
        for (let i = 0; i < positions.length; i += 3) {
          const key = positions.subarray(i, i + 3).join();
          const now = bent[m].positions.subarray(i, i + 3).join();
          expect(places.get(key) ?? now).toBe(now);
          places.set(key, now);
        }
      });
    }
  });

  it.each(['w01/001', 'w02/001', 'armor/001'])('%s: el archivo dice lo mismo que el visor', async (id) => {
    for (const model of (await openDemo(id)).models) {
      const { pieces } = anatomyOf(model);
      const shape: Shape = {
        whole: { size: 60, length: 100, width: -40, depth: 30, volume: 80 },
        pieces: new Map([[0, { ...NO_STRETCH, width: 100, volume: -100 }]]),
        hidden: new Set(pieces.length > 1 ? [pieces.length - 1] : []),
      };
      const written = readModel(writeShape(unpack(model.entry), model, shape)).meshes;
      bendModel(model, shape).forEach(({ triangles, positions, normals }, m) => {
        const used = [...new Set(triangles)];
        for (const v of used) {
          for (let axis = 0; axis < 3; axis++) {
            expect(written[m].positions[v * 3 + axis]).toBeCloseTo(positions[v * 3 + axis], 1);
            expect(Math.abs(written[m].normals[v * 3 + axis] - normals[v * 3 + axis])).toBeLessThan(0.01);
          }
        }
        expect(new Set(written[m].triangles)).toEqual(new Set(triangles));
      });
    }
  });
});

describe('la forma entre los cambios', () => {
  it('se guarda, se deshace de una vez y al volver a cero se olvida', async () => {
    const { models, item } = await openDemo('w01/001');
    const stretch = (length: number, time: number): HistoryAction => {
      return { type: 'edit', time, action: { type: 'stretch', item, models: [models[0]], pieces: [0], values: { length } } };
    };
    let history = [stretch(10, 0), stretch(40, 100)].reduce(historyReducer, EMPTY_HISTORY);
    expect(history.present.shapes.get(models[0].id)?.shape.pieces.get(0)?.length).toBe(40);
    expect(editedItems(history.present)).toEqual([item]);
    expect(isEmpty(historyReducer(history, { type: 'undo' }).present)).toBe(true);
    history = historyReducer(history, stretch(0, 5000));
    expect(isEmpty(history.present)).toBe(true);
  });

  it('esconder y volver a enseñar', async () => {
    const { models, item } = await openDemo('w01/001');
    const hide: EditAction = { type: 'hide', item, models: [models[1]], pieces: null, isHidden: true };
    const off = applyAction(NO_EDITS, hide);
    expect(off.shapes.get(models[1].id)?.shape.hidden.size).toBe(anatomyOf(models[1]).pieces.length);
    expect(isReshaped(off, item.id)).toBe(true);
    expect(isEmpty(applyAction(off, { ...hide, isHidden: false }))).toBe(true);
    expect(isEmpty(applyAction(off, { type: 'reset-shape', models }))).toBe(true);
    expect(isEmpty(applyAction(off, { type: 'remove-item', itemId: item.id }))).toBe(true);
    // Quitar los colores no quita la forma.
    expect(applyAction(off, { type: 'reset', ids: models.map(({ id }) => id) }).shapes).toBe(off.shapes);
  });

  it('en el mod viaja solo el modelo cambiado, y el LEEME lo cuenta', async () => {
    const { models, item } = await openDemo('w01/001');
    const edits = applyAction(NO_EDITS, { type: 'stretch', item, models: [models[0]], pieces: null, values: { length: 100 } });
    const zip = unzipSync(await buildMod(edits, { name: 'Larga', author: '' }));
    const entries = await readArc(new Blob([zip[`Larga/romfs/nativeNX/partial/Larga/${models[0].file}`]]));
    expect(entries.map(({ name, type }) => [name, type])).toEqual([[models[0].id, models[0].entry.type]]);
    const [low, high] = boundsOf(readModel(unpack(entries[0])).meshes, 2);
    const [before, after] = boundsOf(models[0].meshes, 2);
    expect(low).toBeCloseTo(before * 2, 1);
    expect(high).toBeCloseTo(after * 2, 1);
    const readme = new TextDecoder().decode(zip['Larga/LEEME.txt']);
    expect(readme).toContain(`${item.title} (forma retocada)`);
    expect(readme).toContain('Siguen siendo de Capcom');
  });
});
