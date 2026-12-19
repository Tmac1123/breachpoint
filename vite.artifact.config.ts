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
        // images become their own files: the artifact page loads them as plain <img>,
        // no blob: or data: fetches needed
        const base = f.replace(/\.glb$/, '');
        const imageViews = new Set((json.images ?? []).map((im: { bufferView?: number }) => im.bufferView));
        (json.images ?? []).forEach((im: { bufferView?: number; mimeType?: string; uri?: string }, i: number) => {
          if (im.bufferView === undefined) return;
          const bv = json.bufferViews[im.bufferView];
          const ext = im.mimeType === 'image/webp' ? 'webp' : im.mimeType === 'image/png' ? 'png' : 'jpg';
          const name = `${base}_${i}.${ext}`;
          writeFileSync(`${dir}/${name}`, bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength));
          im.uri = name;
          delete im.bufferView;
          delete im.mimeType;
        });
        // repack the buffer without the image bytes
        const parts: Buffer[] = [];
        let off = 0;
        json.bufferViews.forEach((bv: { byteOffset?: number; byteLength: number }, i: number) => {
          if (imageViews.has(i)) return;
          const pad = (4 - (off % 4)) % 4;
          if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
          parts.push(bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength));
          bv.byteOffset = off;
          off += bv.byteLength;
        });
        const packed = Buffer.concat(parts);
        json.buffers[0].byteLength = packed.length;
        json.buffers[0].uri = 'data:application/octet-stream;base64,' + packed.toString('base64');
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
