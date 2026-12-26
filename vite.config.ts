import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { gameFolder } from './dev/game-folder.ts';

/**
 * «Los archivos no salen de tu ordenador» no es solo una promesa: en la versión publicada el navegador tiene orden de
 * no dejar que la página se conecte a ningún sitio.
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const noConnections: Plugin = {
  name: 'taller:no-connections',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
  ],
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'MHGU_');
  return {
    plugins: [react(), gameFolder(env.MHGU_DIR), noConnections],
    // Rutas relativas: la carpeta `dist` funciona en cualquier sitio, también en una subcarpeta de GitHub Pages.
    base: './',
    // El relleno de Vite para navegadores antiguos usa `fetch`, que aquí está prohibido.
    build: { modulePreload: { polyfill: false } },
    test: { include: ['tests/**/*.test.ts'], env },
  };
});
