// Solo para `npm run dev`: sirve la carpeta de tu juego (MHGU_DIR en .env.local) para que la página la abra sola, sin
// tener que elegirla en cada recarga. No entra en la versión publicada.
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';

export function gameFolder(folder: string | undefined): Plugin {
  const root = folder ? path.resolve(folder) : null;
  return {
    name: 'taller:game-folder',
    config: (_, { command }) => ({
      define: { __DEV_GAME__: JSON.stringify(command === 'serve' && root ? path.basename(root) : null) },
    }),
    configureServer(server) {
      if (!root) return;
      server.middlewares.use('/__game', async (request, response) => {
        const url = new URL(request.url ?? '', 'http://localhost');
        const target = path.resolve(root, url.searchParams.get('path') ?? '');
        const inside = target === root || target.startsWith(root + path.sep);
        const info = inside ? await stat(target).catch(() => null) : null;

        if (url.pathname === '/list') {
          const items = info?.isDirectory() ? await readdir(target, { withFileTypes: true }) : [];
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify(items.map((item) => ({ name: item.name, isFolder: item.isDirectory() }))));
        } else if (info?.isFile()) {
          response.setHeader('Content-Type', 'application/octet-stream');
          response.setHeader('Content-Length', info.size);
          createReadStream(target).pipe(response);
        } else {
          // 204 y no 404: que un mod no tenga un archivo es lo normal, y no debe llenar la consola de errores.
          response.statusCode = 204;
          response.end();
        }
      });
    },
  };
}
