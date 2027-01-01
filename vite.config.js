import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** sw.js lleva la huella de la página: así cada versión se descarga entera y nunca se mezclan dos. */
const offline = {
  name: 'offline',
  apply: 'build',
  closeBundle() {
    const page = readFileSync(new URL('./dist/index.html', import.meta.url));
    const sw = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8').replace("'__HASH__'", `'${createHash('sha256').update(page).digest('hex')}'`);
    writeFileSync(new URL('./dist/sw.js', import.meta.url), sw);
  },
};

export default {
  define: { __VERSION__: JSON.stringify(version.split('.')[0]) }, // se sube con cada cambio publicado: el menú la enseña
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: [viteSingleFile(), offline],
  build: { target: 'esnext', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 5000 },
};
