// La lista de armas y armaduras, con sus nombres. Sale de las tablas del propio juego: `resident.arc` dice qué modelo
// usa cada una y `resident_spa.arc` cómo se llama.
import { readArc, unpack } from '../formats/arc.ts';
import { viewOf } from '../formats/bytes.ts';
import { readTexts } from '../formats/text.ts';
import type { GameLayout } from './layout.ts';
import { readColors } from './pigments.ts';
import type { GameSource } from './source.ts';

export type Sex = 'm' | 'f';
export type PartId = 'helm' | 'body' | 'arm' | 'wst' | 'leg';

export const PARTS: { id: PartId; name: string }[] = [
  { id: 'helm', name: 'Cabeza' },
  { id: 'body', name: 'Pecho' },
  { id: 'arm', name: 'Brazos' },
  { id: 'wst', name: 'Cintura' },
  { id: 'leg', name: 'Piernas' },
];

export const ARMOR = 'armor';

/** El orden es el del menú del juego. La clase 05 no existe. */
export const CATEGORIES: { id: string; name: string }[] = [
  { id: 'w00', name: 'Gran espada' },
  { id: 'w01', name: 'Espada y escudo' },
  { id: 'w02', name: 'Martillo' },
  { id: 'w03', name: 'Lanza' },
  { id: 'w04', name: 'Ballesta pesada' },
  { id: 'w06', name: 'Ballesta ligera' },
  { id: 'w07', name: 'Espada larga' },
  { id: 'w08', name: 'Hacha espada' },
  { id: 'w09', name: 'Lanza pistola' },
  { id: 'w10', name: 'Arco' },
  { id: 'w11', name: 'Espadas dobles' },
  { id: 'w12', name: 'Cuerno de caza' },
  { id: 'w13', name: 'Glaive insecto' },
  { id: 'w14', name: 'Hoja de carga' },
  { id: ARMOR, name: 'Armadura' },
];

export const categoryName = (id: string): string => CATEGORIES.find((category) => category.id === id)?.name ?? id;

export interface ItemFile {
  /** Ruta dentro de `nativeNX`. */
  path: string;
  /** Solo en armaduras. */
  part: PartId | null;
  sex: Sex | null;
}

export interface CatalogItem {
  id: string;
  category: string;
  title: string;
  /** Otros nombres del mismo modelo: mejoras del arma o versiones de la armadura. */
  otherNames: string[];
  /** Todos los nombres sin tildes ni mayúsculas, para buscar. */
  search: string;
  files: ItemFile[];
  /** El color con el que el juego la tiñe de fábrica en cada cuerpo. Vacío en las armas. */
  pigment: Partial<Record<Sex, string>>;
}

const LANGUAGES = ['spa', 'eng'];
const TABLES = /^table\\(weapon\d\dBaseData|armorSeriesData|equipBaseColorData)$/;
const TABLE_HEADER = 8;
const NAMES_PER_WEAPON = 6;
const ARMOR_RECORD = 127;
const NAMES_PER_ARMOR = 10;

export const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isReal = (name: string | undefined): name is string => !!name && !/^\(|^-|^DUMMY$/.test(name.trim());
const modelId = (model: number): string => String(model).padStart(3, '0');

type NamedFiles = Map<string, Uint8Array>;

async function readNamed(source: GameSource, path: string, isWanted: (name: string) => boolean): Promise<NamedFiles> {
  const file = await source.open(path);
  if (!file) return new Map();
  const entries = await readArc(file, isWanted);
  return new Map(entries.map((entry) => [entry.name, unpack(entry)]));
}

/** Lee los textos en español y, si el juego no los trae, en inglés. */
async function readAllTexts(source: GameSource, base: string): Promise<(table: string) => string[]> {
  for (const language of LANGUAGES) {
    const pattern = new RegExp(`\\\\(weapon\\d\\dMsgData|armorSeriesData)_${language}$`);
    const files = await readNamed(source, `${base}${language}/arc/resident_${language}.arc`, (name) => pattern.test(name));
    if (!files.size) continue;
    return (table) => {
      const bytes = files.get(`${language}\\table\\${table}_${language}`);
      return bytes ? readTexts(bytes) : [];
    };
  }
  return () => [];
}

interface Draft {
  names: string[];
  extraSearch: string[];
  note?: string;
  pigment: Partial<Record<Sex, string>>;
}

function toItem(category: string, model: string, draft: Draft, files: ItemFile[]): CatalogItem {
  const names = [...new Set(draft.names)];
  const title = names[0] ?? `Modelo ${model}`;
  return {
    id: `${category}/${model}`,
    category,
    title: draft.note ? `${title} (${draft.note})` : title,
    otherNames: names.slice(1),
    search: plain([...names, ...draft.extraSearch, model].join(' ')),
    files,
    pigment: draft.pigment,
  };
}

function addNames(drafts: Map<string, Draft>, model: string, names: string[], extraSearch: string[] = []): Draft {
  const draft = drafts.get(model) ?? { names: [], extraSearch: [], pigment: {} };
  draft.names.push(...names);
  draft.extraSearch.push(...extraSearch);
  drafts.set(model, draft);
  return draft;
}

/** Cada arma tiene un modelo al empezar y, a veces, otro al mejorarla. */
function readWeapons(table: Uint8Array, texts: string[]): Map<string, Draft> {
  const view = viewOf(table);
  const count = view.getUint32(4, true);
  const record = (table.length - TABLE_HEADER) / count;
  const drafts = new Map<string, Draft>();
  for (let i = 0; i < count; i++) {
    const at = TABLE_HEADER + record * i;
    const first = modelId(view.getUint16(at + 4, true));
    const upgraded = modelId(view.getUint16(at + 6, true));
    // Los textos van de dos en dos: nombre y descripción de la forma básica, la final y la perfecta.
    const names = [0, 2, 4].map((offset) => texts[NAMES_PER_WEAPON * i + offset]).filter(isReal);
    if (!names.length) continue;
    addNames(drafts, first, names);
    if (upgraded !== first) addNames(drafts, upgraded, [...names].reverse());
  }
  return drafts;
}

const CONNECTORS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'of', 'the']);

/** «Casco de Rathalos X», «Malla de Rathalos X»… → «Rathalos X»: las palabras finales que comparten las piezas. */
export function setName(pieces: string[]): string {
  const words = pieces.map((piece) => piece.split(' '));
  const shared: string[] = [];
  for (let i = 1; words.every((list) => list.length > i && list.at(-i) === words[0].at(-i)); i++) {
    shared.unshift(words[0].at(-i)!);
  }
  while (shared.length && CONNECTORS.has(shared[0].toLowerCase())) shared.shift();
  const name = shared.join(' ') || pieces[0];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Ficha de una serie de armadura: las piezas que tiene (bytes 6-10), el modelo (11-12), quién la lleva (13-16) y su pigmento. */
function readArmor(table: Uint8Array, texts: string[], colors: string[]): Map<string, Draft> {
  const view = viewOf(table);
  const count = view.getUint32(4, true);
  const drafts = new Map<string, Draft>();
  for (let i = 0; i < count; i++) {
    const at = TABLE_HEADER + ARMOR_RECORD * i;
    const model = view.getUint16(at + 11, true);
    const pieces = PARTS.map((_, p) => texts[NAMES_PER_ARMOR * i + p]).filter(isReal);
    if (!model || !pieces.length) continue;
    const draft = addNames(drafts, modelId(model), [setName(pieces)], pieces);
    const [blademaster, gunner] = [table[at + 15], table[at + 16]];
    if (blademaster !== gunner) draft.note ??= blademaster ? 'espadachín' : 'artillero';
    // Un mismo modelo puede ser una serie para él y otra para ella, cada una con su nombre y su color.
    if (table[at + 13]) draft.pigment.m ??= colors[table[at + 116]];
    if (table[at + 14]) draft.pigment.f ??= colors[table[at + 119]];
  }
  return drafts;
}

/** Lista completa: por tipo, en el orden del juego, y por nombre dentro de cada tipo. */
export async function loadCatalog(source: GameSource, { base }: GameLayout): Promise<CatalogItem[]> {
  const [tables, texts] = await Promise.all([
    readNamed(source, `${base}loc/arc/resident.arc`, (name) => TABLES.test(name)),
    readAllTexts(source, base),
  ]);

  const items: CatalogItem[] = [];
  await Promise.all(
    CATEGORIES.filter(({ id }) => id !== ARMOR).map(async ({ id }) => {
      const table = tables.get(`table\\weapon${id.slice(1)}BaseData`);
      const present = new Set((await source.list(`${base}arc/weapon/${id}`)).map((file) => file.name));
      if (!table) return;
      for (const [model, draft] of readWeapons(table, texts(`weapon${id.slice(1)}MsgData`))) {
        if (!present.has(`${model}.arc`)) continue;
        items.push(toItem(id, model, draft, [{ path: `arc/weapon/${id}/${model}.arc`, part: null, sex: null }]));
      }
    }),
  );

  const armor = tables.get('table\\armorSeriesData');
  if (armor) {
    const colors = readColors(tables.get('table\\equipBaseColorData') ?? new Uint8Array());
    const sexes = await Promise.all(
      (['m', 'f'] as const).map(async (sex) => {
        const folders = await source.list(`${base}arc/player/com/${sex}`);
        return { sex, models: new Set(folders.map((folder) => folder.name)) };
      }),
    );
    for (const [model, draft] of readArmor(armor, texts('armorSeriesData'), colors)) {
      const files = sexes
        .filter(({ models }) => models.has(model))
        .flatMap(({ sex }) => PARTS.map((part) => ({ path: `arc/player/com/${sex}/${model}/${part.id}.arc`, part: part.id, sex })));
      if (files.length) items.push(toItem(ARMOR, model, draft, files));
    }
  }
  const order = CATEGORIES.map(({ id }) => id);
  return items.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.title.localeCompare(b.title, 'es'));
}
