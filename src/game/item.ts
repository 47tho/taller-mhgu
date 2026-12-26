// Abre un arma o una armadura: sus modelos 3D y las texturas de color que se pueden cambiar.
import { ENTRY, unpack } from '../formats/arc.ts';
import type { Picture } from '../formats/bytes.ts';
import { findMaterial, readMaterials, type Blend } from '../formats/materials.ts';
import { readModel, type Mesh } from '../formats/model.ts';
import { decodeTexture, readTextureInfo } from '../formats/texture.ts';
import type { CatalogItem, ItemFile, PartId, Sex } from './catalog.ts';
import type { ActiveEntry } from './mods.ts';

/** Un archivo de dentro de un .arc, con lo que hace falta para volver a escribirlo. */
export interface ItemEntry {
  /** Nombre interno. Sirve de identificador: entre los de su tipo, es único en el juego. */
  id: string;
  part: PartId | null;
  sex: Sex | null;
  /** Mod del que sale, o `null` si es el del juego. */
  mod: string | null;
  /** Ruta del .arc dentro de `nativeNX`. */
  file: string;
  entry: ActiveEntry;
}

export interface ItemTexture extends ItemEntry {
  /** La textura tal como está ahora en el juego. */
  picture: Picture;
  /** Falso en las compartidas (la piel, los reflejos): cambiarlas afectaría a todo lo demás. */
  editable: boolean;
}

export interface ItemMesh extends Mesh {
  texture: ItemTexture;
  blend: Blend;
  cutoff: number;
  /** El juego la tiñe con el pigmento de la armadura. */
  tinted: boolean;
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
  /** Archivos de materiales de los modelos con partes que el juego tiñe. Se llaman igual que su modelo. */
  tinted: ItemEntry[];
}

export type OpenArc = (path: string) => Promise<ActiveEntry[] | null>;

const isShared = (name: string): boolean => name.includes('\\common\\');
/** Formatos en los que se sabe escribir (ver `texture.ts`). */
const WRITABLE = new Set([7, 19, 20, 23, 24]);

function readFile(file: ItemFile, entries: ActiveEntry[]): LoadedItem {
  const { part, sex, path } = file;
  const textures = new Map<string, ItemTexture>();
  const tinted: ItemEntry[] = [];
  const find = (name: string, type: number) => entries.find((entry) => entry.name === name && entry.type === type);

  function texture(name: string): ItemTexture | null {
    const known = textures.get(name);
    if (known) return known;
    const entry = find(name, ENTRY.texture);
    if (!entry) return null;
    const bytes = unpack(entry);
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
      if (!material || !used) continue;
      const { blend, cutoff } = material;
      // Algunas armas llevan la misma marca, pero el pigmento es solo de las armaduras.
      meshes.push({ ...mesh, texture: used, blend, cutoff, tinted: part !== null && material.tinted });
    }
    if (!meshes.length) continue;
    models.push({ name: entry.name, part, sex, meshes });
    if (meshes.some((mesh) => mesh.tinted)) {
      tinted.push({ id: entry.name, part, sex, mod: materialsEntry.mod, file: path, entry: materialsEntry });
    }
  }
  return { models, textures: [...textures.values()], tinted };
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
      return entries ? readFile(file, entries) : { models: [], textures: [], tinted: [] };
    }),
  );
  return {
    models: files.flatMap((file) => file.models),
    textures: files.flatMap((file) => file.textures),
    tinted: files.flatMap((file) => file.tinted),
  };
}
