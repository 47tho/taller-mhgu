// De dónde salen los archivos del juego. El resto del programa no sabe si vienen de una carpeta del ordenador, del
// servidor de desarrollo o de la memoria (el ejemplo y los tests): solo usa esta interfaz.

export interface FolderItem {
  name: string;
  isFolder: boolean;
}

export interface GameSource {
  /** Nombre que se enseña en pantalla. */
  readonly label: string;
  /** Abre un archivo, o `null` si no existe. Las rutas usan `/` y son relativas a la carpeta elegida. */
  open(path: string): Promise<Blob | null>;
  /** Contenido de una carpeta. Vacío si no existe. */
  list(path: string): Promise<FolderItem[]>;
}

const segments = (path: string): string[] => path.split('/').filter(Boolean);
const isMissing = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'TypeMismatchError');

/** Carpeta elegida con el selector del navegador. Nada sale del ordenador: el navegador lee el disco directamente. */
export class DirectorySource implements GameSource {
  readonly label: string;
  private readonly root: FileSystemDirectoryHandle;
  private readonly folders = new Map<string, Promise<FileSystemDirectoryHandle | null>>();

  constructor(root: FileSystemDirectoryHandle) {
    this.root = root;
    this.label = root.name;
  }

  private folder(parts: string[]): Promise<FileSystemDirectoryHandle | null> {
    if (!parts.length) return Promise.resolve(this.root);
    const key = parts.join('/');
    let found = this.folders.get(key);
    if (!found) {
      found = this.folder(parts.slice(0, -1)).then(async (parent) => {
        try {
          return parent ? await parent.getDirectoryHandle(parts[parts.length - 1]) : null;
        } catch (error) {
          if (isMissing(error)) return null;
          throw error;
        }
      });
      this.folders.set(key, found);
      // Un fallo pasajero (por ejemplo, sin permiso) no debe quedarse guardado.
      found.catch(() => this.folders.delete(key));
    }
    return found;
  }

  async open(path: string): Promise<Blob | null> {
    const parts = segments(path);
    const name = parts.pop();
    const folder = await this.folder(parts);
    if (!folder || !name) return null;
    try {
      return await (await folder.getFileHandle(name)).getFile();
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async list(path: string): Promise<FolderItem[]> {
    const folder = await this.folder(segments(path));
    const items: FolderItem[] = [];
    if (folder) for await (const [name, handle] of folder.entries()) items.push({ name, isFolder: handle.kind === 'directory' });
    return items;
  }
}

/** Un conjunto cerrado de archivos: el ejemplo, los tests o una carpeta elegida en Firefox y Safari. */
export class FilesSource implements GameSource {
  readonly label: string;
  /** Cada archivo se pide cuando hace falta: así el ejemplo no fabrica lo que nadie abre. */
  private readonly files: ReadonlyMap<string, () => Blob>;
  private readonly folders = new Map<string, Map<string, FolderItem>>();

  constructor(label: string, files: ReadonlyMap<string, () => Blob>) {
    this.label = label;
    this.files = files;
    for (const path of files.keys()) {
      const parts = segments(path);
      parts.forEach((name, depth) => {
        const parent = parts.slice(0, depth).join('/');
        const items = this.folders.get(parent) ?? new Map<string, FolderItem>();
        items.set(name, { name, isFolder: depth < parts.length - 1 });
        this.folders.set(parent, items);
      });
    }
  }

  async open(path: string): Promise<Blob | null> {
    return this.files.get(segments(path).join('/'))?.() ?? null;
  }

  async list(path: string): Promise<FolderItem[]> {
    return [...(this.folders.get(segments(path).join('/'))?.values() ?? [])];
  }
}

/** Carpeta que sirve `npm run dev` cuando hay un `MHGU_DIR` en `.env.local` (ver `dev/game-folder.ts`). */
export class DevServerSource implements GameSource {
  readonly label: string;

  constructor(label: string) {
    this.label = label;
  }

  async open(path: string): Promise<Blob | null> {
    const response = await fetch(`/__game/file?path=${encodeURIComponent(path)}`);
    if (response.status === 204) return null;
    if (!response.ok) throw new Error(`El servidor de desarrollo no pudo leer ${path}.`);
    return response.blob();
  }

  async list(path: string): Promise<FolderItem[]> {
    const response = await fetch(`/__game/list?path=${encodeURIComponent(path)}`);
    return response.ok ? response.json() : [];
  }
}
