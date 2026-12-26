// Un «juego» en miniatura, en memoria y con la misma estructura que el de verdad. Es lo que se ve al entrar, hasta que
// eliges tu carpeta: así cualquiera puede usar el taller sin tener el juego.
import { ENTRY } from '../formats/arc.ts';
import { viewOf } from '../formats/bytes.ts';
import { createTexts } from '../formats/text.ts';
import { createTexture } from '../formats/texture.ts';
import { PARTS, type PartId, type Sex } from '../game/catalog.ts';
import { PIGMENTS } from '../game/pigments.ts';
import { FilesSource } from '../game/source.ts';
import { createArc, createMaterials, createModel, type DemoMaterial } from './files.ts';
import { mallet, practiceArmor, swordAndShield, TINTED, type DemoGear } from './gear.ts';

const BC3 = 23;

/** Mete un arma o una pieza en un .arc. `folder` es la ruta interna, como `weapon\w01\one001`. */
export function packGear(gear: DemoGear, folder: string, textureName: string): Uint8Array<ArrayBuffer> {
  const texture = `${folder}\\${textureName}_BM`;
  return createArc([
    { name: texture, type: ENTRY.texture, data: createTexture(gear.texture, BC3) },
    ...gear.models.flatMap(({ name, meshes }) => {
      const materials: DemoMaterial[] = [{ name: `mat_${name}`, texture }];
      if (meshes.some((mesh) => mesh.material === TINTED)) materials.push({ name: `mat_${name}_sym`, texture, tinted: true });
      return [
        { name: `${folder}\\${name}`, type: ENTRY.material, data: createMaterials(materials) },
        { name: `${folder}\\${name}`, type: ENTRY.model, data: createModel(materials.map((material) => material.name), meshes) },
      ];
    }),
  ]);
}

/** Tabla de una clase de arma: cabecera de 8 bytes y una ficha por arma, con sus dos modelos. */
export function weaponTable(models: [number, number][]): Uint8Array {
  const record = 32;
  const out = new Uint8Array(8 + record * models.length);
  const view = viewOf(out);
  view.setUint32(4, models.length, true);
  models.forEach(([first, upgraded], i) => {
    view.setUint16(8 + record * i + 4, first, true);
    view.setUint16(8 + record * i + 6, upgraded, true);
  });
  return out;
}

export interface ArmorRow {
  model: number;
  blademaster: boolean;
  gunner: boolean;
  /** Para cada cuerpo que la puede llevar, el puesto de su pigmento en la tabla de colores. */
  pigments?: Partial<Record<Sex, number>>;
}

export function armorTable(rows: ArmorRow[]): Uint8Array {
  const record = 127;
  const out = new Uint8Array(8 + record * rows.length);
  const view = viewOf(out);
  view.setUint32(4, rows.length, true);
  rows.forEach(({ model, blademaster, gunner, pigments = {} }, i) => {
    const at = 8 + record * i;
    view.setUint16(at + 11, model, true);
    out[at + 15] = Number(blademaster);
    out[at + 16] = Number(gunner);
    (['m', 'f'] as const).forEach((sex, s) => {
      out[at + 13 + s] = Number(sex in pigments);
      out[at + 116 + 3 * s] = pigments[sex] ?? 0;
    });
  });
  return out;
}

/** Tabla de los colores con los que tiñe el juego, en `#rrggbb`. */
export function colorTable(colors: string[]): Uint8Array {
  const out = new Uint8Array(8 + 3 * colors.length);
  colors.forEach((color, i) => {
    const value = Number.parseInt(color.slice(1), 16);
    out.set([value >> 16, (value >> 8) & 255, value & 255], 8 + 3 * i);
  });
  return out;
}

/** Los textos de cada arma: nombre y descripción de sus tres formas. */
const weaponTexts = (names: string[]): string[] => names.flatMap((name) => [name, '']);
const armorTexts = (pieces: string[]): string[] => [...pieces, ...pieces.map(() => '')];

/** Sin teñir, los del menú y el granate de la armadura de aprendiz. */
const COLORS = ['#ffffff', ...PIGMENTS.map(({ color }) => color), '#b22e2d'];

const ARMOR_PIECES: Record<PartId, string> = {
  helm: 'Yelmo de aprendiz',
  body: 'Peto de aprendiz',
  arm: 'Guantes de aprendiz',
  wst: 'Faldón de aprendiz',
  leg: 'Botas de aprendiz',
};

/** Fabrica el archivo la primera vez que se pide y lo guarda. */
function lazy(create: () => Uint8Array<ArrayBuffer>): () => Blob {
  let file: Blob | undefined;
  return () => (file ??= new Blob([create()]));
}

export function createDemo(): FilesSource {
  const files = new Map<string, () => Blob>();
  const base = 'nativeNX';
  files.set(`${base}/arc/weapon/w01/001.arc`, lazy(() => packGear(swordAndShield(), 'weapon\\w01\\one001', 'one001')));
  files.set(`${base}/arc/weapon/w02/001.arc`, lazy(() => packGear(mallet(), 'weapon\\w02\\ham001', 'ham001')));
  for (const sex of ['m', 'f'] as const) {
    for (const { id } of PARTS) {
      const pack = () => packGear(practiceArmor(id, sex), `player\\mod\\${sex}\\pl001`, `${sex}_${id}001`);
      files.set(`${base}/arc/player/com/${sex}/001/${id}.arc`, lazy(pack));
    }
  }

  const none = weaponTexts(['(Ninguna)', '(Ninguna)', '(Ninguna)']);
  const table = (name: string, data: Uint8Array) => ({ name: `table\\${name}`, type: 1, data });
  const text = (name: string, texts: string[]) => ({
    name: `spa\\table\\${name}_spa`,
    type: ENTRY.text,
    data: createTexts(name, texts),
  });
  const tables = () =>
    createArc([
      table('weapon01BaseData', weaponTable([[0, 0], [1, 1]])),
      table('weapon02BaseData', weaponTable([[0, 0], [1, 1]])),
      table('armorSeriesData', armorTable([{ model: 1, blademaster: true, gunner: true, pigments: { m: 13, f: 13 } }])),
      table('equipBaseColorData', colorTable(COLORS)),
    ]);
  const names = () =>
    createArc([
      text('weapon01MsgData', [...none, ...weaponTexts(['Espada de prácticas', 'Espada de ensayo', 'Espada de instructor'])]),
      text('weapon02MsgData', [...none, ...weaponTexts(['Mazo de feria', 'Mazo de campeonato', 'Mazo del gran premio'])]),
      text('armorSeriesData', armorTexts(PARTS.map(({ id }) => ARMOR_PIECES[id]))),
    ]);
  files.set(`${base}/loc/arc/resident.arc`, lazy(tables));
  files.set(`${base}/spa/arc/resident_spa.arc`, lazy(names));
  return new FilesSource('Equipo de ejemplo', files);
}
