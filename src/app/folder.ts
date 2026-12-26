// Pedir una carpeta a la persona y recordarla para la próxima vez.
import { DirectorySource, FilesSource, type GameSource } from '../game/source.ts';

// Todavía no están en los tipos de TypeScript: solo los tienen Chrome, Edge y otros navegadores basados en Chromium.
declare global {
  interface Window {
    showDirectoryPicker?(options?: { id?: string; mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>;
  }
  interface FileSystemHandle {
    queryPermission?(): Promise<PermissionState>;
    requestPermission?(): Promise<PermissionState>;
  }
}

/** Abre el selector de carpetas. Devuelve `null` si la persona lo cierra sin elegir. */
export async function pickFolder(): Promise<GameSource | null> {
  if (!window.showDirectoryPicker) return pickFileList();
  try {
    const handle = await window.showDirectoryPicker({ id: 'mhgu' });
    await remember(handle);
    return new DirectorySource(handle);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

/** Firefox y Safari no dan acceso a la carpeta, pero sí una lista con todos sus archivos. */
function pickFileList(): Promise<GameSource | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      if (!files.length) return resolve(null);
      const [label] = files[0].webkitRelativePath.split('/');
      // La ruta empieza por el nombre de la carpeta elegida, y aquí se trabaja desde dentro de ella.
      const paths = files.map((file) => [file.webkitRelativePath.slice(label.length + 1), () => file] as const);
      resolve(new FilesSource(label, new Map(paths)));
    });
    input.click();
  });
}

// --- La última carpeta, guardada en el navegador -----------------------------------------------------------------

const STORE = 'folders';
const LAST = 'last';

function openStore(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('taller-mhgu', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result.transaction(STORE, mode).objectStore(STORE));
    request.onerror = () => reject(request.error);
  });
}

async function remember(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    (await openStore('readwrite')).put(handle, LAST);
  } catch {
    // En una ventana privada puede no haber dónde guardarlo. No es grave: se vuelve a elegir y ya.
  }
}

/** La última carpeta que se abrió, y si el navegador deja leerla ya o antes hay que volver a dar permiso. */
export async function lastFolder(): Promise<{ handle: FileSystemDirectoryHandle; isAllowed: boolean } | null> {
  try {
    const request = (await openStore('readonly')).get(LAST);
    const handle = await new Promise<FileSystemDirectoryHandle | undefined>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return handle ? { handle, isAllowed: (await handle.queryPermission?.()) === 'granted' } : null;
  } catch {
    return null;
  }
}

/** Vuelve a abrir una carpeta recordada. Hay que llamarla desde un clic: el navegador puede pedir permiso. */
export async function reopenFolder(handle: FileSystemDirectoryHandle): Promise<GameSource | null> {
  return (await handle.requestPermission?.()) === 'granted' ? new DirectorySource(handle) : null;
}
