// Abre un arma o una armadura: sus modelos 3D y las texturas de color que se pueden cambiar.
import { ENTRY, unpack } from '../formats/arc.ts';
import type { Picture } from '../formats/bytes.ts';
import { findMaterial, readMaterials, type Blend } from '../formats/materials.ts';
import { readModel, type Mesh } from '../formats/model.ts';
import { decodeTexture, readTextureInfo } from '../formats/texture.ts';
import type { CatalogItem, ItemFile, PartId, Sex } from './catalog.ts';
import type { ActiveEntry } from './mods.ts';

export interface ItemTexture {
  /** Nombre interno. Sirve de identificador: es único en el juego. */
  id: string;
  part: PartId | null;
  sex: Sex | null;
  /** La textura tal como está ahora en el juego. */
  picture: Picture;
  /** Falso en las compartidas (la piel, los reflejos): cambiarlas afectaría a todo lo demás. */
  editable: boolean;
  /** Mod del que sale, o `null` si es la del juego. */
  mod: string | null;
  /** Lo que hace falta para volver a escribirla. */
  file: string;
  entry: ActiveEntry;
}

export interface ItemMesh extends Mesh {
  texture: ItemTexture;
  blend: Blend;
  cutoff: number;
}

export interface ItemModel {
  name: string;
  part: PartId | null;
  sex: Sex | null;
  meshes: ItemMesh[];
}

export interface LoadedItem {
  models: ItemModel[];
  textures: ItemTexture[];
}

export type OpenArc = (path: string) => Promise<ActiveEntry[] | null>;

const isShared = (name: string): boolean => name.includes('\\common\\');
/** Formatos en los que se sabe escribir (ver `texture.ts`). */
const WRITABLE = new Set([7, 19, 20, 23, 24]);

function readFile(file: ItemFile, entries: ActiveEntry[]): LoadedItem {
  const textures = new Map<string, ItemTexture>();
  const find = (name: string, type: number) => entries.find((entry) => entry.name === name && entry.type === type);

  function texture(name: string): ItemTexture | null {
    const known = textures.get(name);
    if (known) return known;
    const entry = find(name, ENTRY.texture);
    if (!entry) return null;
    const bytes = unpack(entry);
    const { part, sex, path } = file;
    const editable = !isShared(name) && WRITABLE.has(readTextureInfo(bytes).format);
    const loaded = { id: name, part, sex, picture: decodeTexture(bytes), editable, mod: entry.mod, file: path, entry };
    textures.set(name, loaded);
    return loaded;
  }

  const models: ItemModel[] = [];
  for (const entry of entries) {
    if (entry.type !== ENTRY.model) continue;
    const model = readModel(unpack(entry));
    const materialsEntry = find(entry.name, ENTRY.material);
    if (!materialsEntry) continue;
    const materials = readMaterials(unpack(materialsEntry));
    const meshes: ItemMesh[] = [];
    for (const mesh of model.meshes) {
      const material = findMaterial(materials, model.materials[mesh.material]);
      const used = material?.texture ? texture(material.texture) : null;
      if (material && used) meshes.push({ ...mesh, texture: used, blend: material.blend, cutoff: material.cutoff });
    }
    if (meshes.length) models.push({ name: entry.name, part: file.part, sex: file.sex, meshes });
  }
  return { models, textures: [...textures.values()] };
}

/** Carga una pieza entera, o solo los archivos que cumplan la condición (para las miniaturas basta un sexo). */
export async function loadItem(
  item: CatalogItem,
  openArc: OpenArc,
  wanted: (file: ItemFile) => boolean = () => true,
): Promise<LoadedItem> {
  const files = await Promise.all(
    item.files.filter(wanted).map(async (file) => {
      const entries = await openArc(file.path);
      return entries ? readFile(file, entries) : { models: [], textures: [] };
    }),
  );
  return { models: files.flatMap((file) => file.models), textures: files.flatMap((file) => file.textures) };
}
