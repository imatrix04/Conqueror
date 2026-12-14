import { defineConfig } from 'vite';

export default defineConfig({
  // Chemins relatifs : Electron charge la page depuis le disque.
  base: './',
  build: { chunkSizeWarningLimit: 2000 },
});
