import { defineConfig } from 'vite';

// Относительный base: сборка работает из любой подпапки GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
});
