// Works out where both hands go on every gun, knife and grenade, and saves it to src/gripfits.json.
// Run it after changing a held model, a grip in viewarms.ts or the gloves:
//   npm run build && npx vite preview --port 5400 &   then   node tools/grip-fits.mjs http://localhost:5400/
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5400/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 640, height: 400 } });
p.on('pageerror', (e) => console.log('page error:', e.message));
await p.goto(url + '?q=low');
await p.waitForFunction(() => !document.getElementById('play').disabled, null, { timeout: 240000 });
await p.evaluate(() => { window.__bp.input.lock = async () => true; window.__bp.settings.pointer = 'mouse'; setTimeout(() => document.getElementById('play').click(), 0); });
await p.waitForFunction(() => window.__bp.match?.player, null, { timeout: 240000 });
const fits = await p.evaluate(() => window.__bp.match.player.vm.arms.bakeFits());
await b.close();
writeFileSync(new URL('../src/gripfits.json', import.meta.url), `{\n${Object.entries(fits).map(([k, f]) => `"${k}": ${JSON.stringify(f)}`).join(',\n')}\n}\n`);
console.log(`${Object.keys(fits).length} grips saved`);
