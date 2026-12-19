import { defineConfig } from 'vite';
// base './' so the build works on GitHub Pages subpaths and as a Claude artifact
export default defineConfig({ base: './', build: { target: 'es2020', chunkSizeWarningLimit: 1000 } });
