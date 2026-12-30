// Draws the test pictures with the app's own renderer: node compare.mjs <page address> <out folder> [size] [name ...]
// SHOTS=file.json draws other shots, FLAWS=1 adds the small flaws that Blender's pictures don't have.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const [address, out, size = '900', ...names] = process.argv.slice(2);
const shots = JSON.parse(readFileSync(process.env.SHOTS ?? new URL('./shots.json', import.meta.url)));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(size), height: Number(size) } });
page.on('console', (message) => console.log(message.text()));
page.on('pageerror', (error) => console.log('Error:', error.message));
await page.goto(`${address}/tools/photo/compare.html?size=${size}${process.env.FLAWS ? '&flaws' : ''}`);
await page.waitForFunction(() => window.shoot, null, { timeout: 30_000 });
for (const [name, shot] of Object.entries(shots)) {
  if (names.length && !names.includes(name)) continue;
  const started = Date.now();
  const url = await page.evaluate((s) => window.shoot(s), shot);
  writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(name, Date.now() - started, 'ms');
}
await browser.close();
