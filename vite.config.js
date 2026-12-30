import { viteSingleFile } from 'vite-plugin-singlefile';

export default {
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'esnext', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 5000 },
};
