import { viteSingleFile } from 'vite-plugin-singlefile';

export default {
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: [viteSingleFile()],
  build: { target: 'esnext', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 5000 },
};
