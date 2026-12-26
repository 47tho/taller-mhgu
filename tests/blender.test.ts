import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { toBlender } from '../src/blender/export.ts';
import { fromBlender, type CurrentModel } from '../src/blender/import.ts';
import { createDemo } from '../src/demo/index.ts';
import { readArc, unpack } from '../src/formats/arc.ts';
import { viewOf } from '../src/formats/bytes.ts';
import type { Gltf } from '../src/formats/glb.ts';
import { readModel } from '../src/formats/model.ts';
import { ARMOR, loadCatalog } from '../src/game/catalog.ts';
import { loadItem } from '../src/game/item.ts';
import { findLayout } from '../src/game/layout.ts';
import { openActiveArc } from '../src/game/mods.ts';
import { applyAction, isEmpty, NO_EDITS } from '../src/skin/edits.ts';
import { buildMod } from '../src/skin/export.ts';
import { NO_SHAPE } from '../src/skin/shape.ts';

async function open(isArmor: boolean) {
  const demo = createDemo();
  const layout = (await findLayout(demo))!;
  const entry = (await loadCatalog(demo, layout)).find(({ category }) => (category === ARMOR) === isArmor)!;
  // Un solo cuerpo, como en la web.
  const { models } = await loadItem(entry, (path) => openActiveArc(demo, layout, [], path), ({ sex }) => sex !== 'f');
  const file = await toBlender(models.map((model, i) => ({ name: `Parte ${i}`, model, shape: NO_SHAPE })), { pictures: new Map(), tints: new Map() });
  const current = models.map((model): CurrentModel => ({ original: model, current: model, shape: NO_SHAPE }));
  return { file, current, item: { id: entry.id, title: entry.title, category: entry.category, palette: [] } };
}

/** Cambia la descripción de un .glb, que es lo que hace Blender al mover, borrar o renombrar. */
function edit(file: Uint8Array, change: (json: Required<Gltf>) => void): Uint8Array {
  const length = viewOf(file).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length))) as Required<Gltf>;
  change(json);
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(file.length - length + padded).fill(0x20);
  out.set(file.subarray(0, 20));
  out.set(text, 20);
  out.set(file.subarray(20 + length), 20 + padded);
  viewOf(out).setUint32(8, out.length, true);
  viewOf(out).setUint32(12, padded, true);
  return out;
}

const firstMesh = ({ nodes }: Required<Gltf>) => nodes.find(({ mesh }) => mesh !== undefined)!;

describe('ida y vuelta con Blender', () => {
  it.each([false, true])('lo que no se toca vuelve como «sin cambios» (armadura: %s)', async (isArmor) => {
    const { file, current } = await open(isArmor);
    const { changed, same, ignored } = fromBlender(file, current);
    expect([changed.length, same.length, ignored]).toEqual([0, current.length, []]);
  });

  it('una pieza movida diez centímetros se mueve igual en el archivo del juego', async () => {
    const { file, current } = await open(false);
    const moved = edit(file, (json) => (firstMesh(json).translation = [0, 0.1, 0]));
    const [{ original, own }] = fromBlender(moved, current).changed;
    const before = original.meshes[0].positions.filter((_, i) => i % 3 === 1);
    const after = readModel(unpack(own.entry)).meshes[0].positions.filter((_, i) => i % 3 === 1);
    expect(Math.max(...after) - Math.max(...before)).toBeCloseTo(10, 1);
    expect(Math.min(...after) - Math.min(...before)).toBeCloseTo(10, 1);
  });

  it('una pieza borrada deja de verse', async () => {
    const { file, current } = await open(false);
    const model = current.find(({ original }) => original.meshes.length > 1) ?? current[0];
    const gone = `:${model.original.meshes[0].index}]`;
    const cut = edit(file, (json) => {
      for (const node of json.nodes) if (node.name?.endsWith(gone)) delete node.mesh;
    });
    if (model.original.meshes.length === 1) return expect(() => fromBlender(cut, [model])).toThrow('ninguna pieza');
    const { own } = fromBlender(cut, current).changed.find(({ original }) => original === model.original)!;
    expect(own.meshes[0].positions).toHaveLength(3);
  });

  it('avisa de lo que no usa un material de la pieza', async () => {
    const { file, current } = await open(false);
    const odd = edit(file, (json) => {
      json.materials.push({ name: 'Material' });
      json.meshes.push({ primitives: [{ ...json.meshes[0].primitives[0], material: json.materials.length - 1 }] });
      json.scenes[0].nodes!.push(json.nodes.push({ name: 'Cube', mesh: json.meshes.length - 1 }) - 1);
    });
    const { changed, ignored } = fromBlender(odd, current);
    expect([changed.length, ignored]).toEqual([0, ['Cube']]);
  });

  it('no acepta el archivo de otra pieza ni uno que no es un .glb', async () => {
    const [weapon, armor] = [await open(false), await open(true)];
    expect(() => fromBlender(weapon.file, armor.current)).toThrow('es de otra pieza');
    expect(() => fromBlender(new Uint8Array(64), armor.current)).toThrow('No es un archivo .glb');
  });

  it('el mod lleva el modelo de Blender, y quitarlo lo deja todo como estaba', async () => {
    const { file, current, item } = await open(false);
    const { changed } = fromBlender(edit(file, (json) => (firstMesh(json).translation = [0, 0.1, 0])), current);
    const edits = applyAction(NO_EDITS, { type: 'import-models', item, models: changed, fileName: 'mio.glb' });
    const zip = unzipSync(await buildMod(edits, { name: 'Prueba', author: '' }));
    const arc = Object.entries(zip).find(([path]) => path.endsWith('.arc'))![1];
    const [entry] = await readArc(new Blob([arc.slice()]));
    expect(readModel(unpack(entry)).meshes[0].positions).toEqual(changed[0].own.meshes[0].positions);
    expect(isEmpty(applyAction(edits, { type: 'remove-models', models: [changed[0].original] }))).toBe(true);
  });
});
