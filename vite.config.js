import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { validarPlugin } from './scripts/validar.js';
export default defineConfig({
  base: './',
  plugins: [validarPlugin(), viteSingleFile()],
  build: { target: 'es2019', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 4000 },
  server: { port: 5173 },
});
