import { defineConfig } from 'vite';
// base './' so the build works on GitHub Pages subpaths and as a Claude artifact
export default defineConfig({ base: './', define: { __MODEL_EXT__: JSON.stringify('.glb') }, build: { target: 'es2020', chunkSizeWarningLimit: 1000 } });
