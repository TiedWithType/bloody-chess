import { defineConfig } from 'vite';

export default defineConfig({
  // Wątek AI importuje silnik szachowy jako moduł ES.
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
