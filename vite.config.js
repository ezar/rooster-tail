import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default {
  define: { __VERSION__: JSON.stringify(version.split('.')[0]) }, // se sube con cada cambio publicado: el menú la enseña
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: [viteSingleFile()],
  build: { target: 'esnext', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 5000 },
};
