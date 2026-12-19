import { defineConfig } from 'vite';
// Build for a Claude artifact page: Three.js loads from the jsDelivr CDN via an import map,
// so the page only ships this game's own code.
const V = '0.170.0';
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-artifact',
    minify: false,
    modulePreload: false,
    rollupOptions: { external: ['three', /^three\/examples\//] },
  },
  plugins: [{
    name: 'three-importmap',
    transformIndexHtml(html) {
      const map = { imports: { three: `https://cdn.jsdelivr.net/npm/three@${V}/build/three.module.js`, 'three/examples/jsm/': `https://cdn.jsdelivr.net/npm/three@${V}/examples/jsm/` } };
      return html.replace('<script type="module"', `<script type="importmap">${JSON.stringify(map)}</script>\n<script type="module"`);
    },
  }],
});
