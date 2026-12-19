import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
// Build for a Claude artifact page: Three.js loads from the jsDelivr CDN via an import map,
// so the page only ships this game's own code.
const V = '0.170.0';
export default defineConfig({
  base: './',
  // artifact pages can't serve .glb, so models ship as glTF JSON with the binary embedded
  define: { __MODEL_EXT__: JSON.stringify('.json') },
  build: {
    outDir: 'dist-artifact',
    minify: false,
    modulePreload: false,
    rollupOptions: { external: ['three', /^three\/examples\//] },
  },
  plugins: [{
    name: 'glb-to-json',
    closeBundle() {
      const dir = 'dist-artifact/models';
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.glb')) continue;
        const b = readFileSync(`${dir}/${f}`);
        const jsonLen = b.readUInt32LE(12);
        const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
        const binStart = 20 + jsonLen;
        const bin = b.subarray(binStart + 8, binStart + 8 + b.readUInt32LE(binStart));
        json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64');
        writeFileSync(`${dir}/${f.replace(/\.glb$/, '.json')}`, JSON.stringify(json));
        rmSync(`${dir}/${f}`);
      }
    },
  }, {
    name: 'three-importmap',
    transformIndexHtml(html) {
      const map = { imports: { three: `https://cdn.jsdelivr.net/npm/three@${V}/build/three.module.js`, 'three/examples/jsm/': `https://cdn.jsdelivr.net/npm/three@${V}/examples/jsm/` } };
      return html.replace('<script type="module"', `<script type="importmap">${JSON.stringify(map)}</script>\n<script type="module"`);
    },
  }],
});
