/** Draws the cube with the real shader in Chrome and looks at the pixels. Left out where there's no Chrome. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Hold } from '../src/cube/hold';
import { FACES, NORMALS, type Face, type Vec } from '../src/cube/state';
import { DISTANCE, FIELD, type Look, USUAL_LOOK, holdTurn, lookTurn } from '../src/view3d/look';
import { cross, multiply, rotate } from '../src/view3d/quat';
import { PLASTIC } from '../src/view3d/studio';

export interface Shot { size: number; look: Look; hold: Hold; angles?: [number, number]; black?: boolean }

const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const ONE_UP: Record<Face, Hold> = {
  U: { up: 'U', front: 'F' }, D: { up: 'D', front: 'F' }, F: { up: 'F', front: 'U' }, B: { up: 'B', front: 'U' }, R: { up: 'R', front: 'F' }, L: { up: 'L', front: 'F' },
};
const each = (shot: (face: Face) => Shot) => Object.fromEntries(FACES.map((face) => [face, shot(face)])) as Record<Face, Shot>;
const straight = each((face) => ({ size: 400, look: { turn: 0, height: 90 }, hold: ONE_UP[face] }));
const below = each((face) => ({ size: 200, look: { turn: 30, height: -24 }, hold: { up: ONE_UP[face].front, front: face } }));
const usual: Shot = { size: 1206, look: USUAL_LOOK, hold: ONE_UP.U };
const midTurn: Shot = { size: 600, look: { turn: 45, height: 30 }, hold: ONE_UP.U, angles: [0, Math.PI / 4] };
const twisted: Shot = { size: 400, look: { turn: 15, height: 20 }, hold: ONE_UP.D, angles: [-0.6, 0.6] };
const black = [0, 60, 120].map((turn): Shot => ({ size: 200, look: { turn, height: 24 }, hold: ONE_UP.D, black: true }));
const SHOTS = [...Object.values(straight), ...Object.values(below), usual, midTurn, twisted, ...black];

const pixels = new Map<Shot, Uint8Array>();

async function draw(chrome: string): Promise<void> {
  const page = fileURLToPath(new URL('view3d-picture.page.ts', import.meta.url));
  const built = await build({
    configFile: false, logLevel: 'error', base: './',
    build: { write: false, target: 'esnext', minify: false, rolldownOptions: { input: page, output: { entryFileNames: 'page.js' } } },
  });
  const files = new Map((built as { output: ({ fileName: string } & ({ code: string } | { source: string | Uint8Array }))[] }).output
    .map((file) => [`/${file.fileName}`, 'code' in file ? file.code : file.source]));
  files.set('/', '<!doctype html><body><script type="module" src="page.js"></script>');
  files.set('/shots', JSON.stringify(SHOTS));

  const home = mkdtempSync(join(tmpdir(), 'cube-chrome-'));
  await new Promise<void>((done, fail) => {
    const server = createServer((request, response) => {
      const shot = /^\/shot\/(\d+)$/.exec(request.url!);
      if (!shot) {
        const file = files.get(request.url!);
        response.writeHead(file === undefined ? 404 : 200, { 'Content-Type': request.url!.endsWith('.js') ? 'text/javascript' : request.url === '/' ? 'text/html' : 'application/octet-stream' });
        response.end(file);
        return;
      }
      const parts: Buffer[] = [];
      request.on('data', (part: Buffer) => parts.push(part)).on('end', () => {
        pixels.set(SHOTS[Number(shot[1])], Buffer.concat(parts));
        response.end();
        if (pixels.size === SHOTS.length) stop();
      });
    }).listen(0, '127.0.0.1', () => {
      child = spawn(chrome, ['--headless', `--user-data-dir=${home}`, '--no-first-run', '--disable-extensions', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        `http://127.0.0.1:${(server.address() as AddressInfo).port}/`], { stdio: 'ignore', timeout: 50_000 }).on('exit', () => { server.close(); if (pixels.size === SHOTS.length) done(); else fail(new Error('Chrome stopped early')); });
      // The other tests go first.
      if (child.pid) setPriority(child.pid, 10);
    });
    let child: ReturnType<typeof spawn>;
    const stop = () => { server.closeAllConnections(); child.kill(); };
  });
  // Chrome's last helpers may still be writing to it.
  try {
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    // Chrome's helpers can still be writing after it exits. A leftover temporary folder does no harm.
  }
}

type Colour = [number, number, number];
/** The colour at a place in the picture, between its four nearest pixels. */
function at(shot: Shot, x: number, y: number): Colour {
  const data = pixels.get(shot)!;
  const [i, j] = [Math.floor(x - 0.5), Math.floor(shot.size - y - 0.5)];
  const [u, v] = [x - 0.5 - i, shot.size - y - 0.5 - j];
  return [0, 1, 2].map((k) => {
    const pixel = (a: number, b: number) => data[((j + b) * shot.size + i + a) * 4 + k];
    return (pixel(0, 0) * (1 - u) + pixel(1, 0) * u) * (1 - v) + (pixel(0, 1) * (1 - u) + pixel(1, 1) * u) * v;
  }) as Colour;
}
/** Where a point of the cube is in the picture. */
function seen(shot: Shot, point: Vec): [number, number] {
  const [x, y, z] = rotate(multiply(lookTurn(shot.look), holdTurn(shot.hold)), point);
  const scale = shot.size / 2 / Math.tan((FIELD * Math.PI) / 360) / (DISTANCE - z);
  return [shot.size / 2 + x * scale, shot.size / 2 - y * scale];
}
const on = (face: Face, right: number, up: number, out = 1.5): Vec => {
  const n = NORMALS[face];
  const a: Vec = [Math.abs(n[1]), Math.abs(n[2]), Math.abs(n[0])];
  const b = cross(n, a);
  return [0, 1, 2].map((k) => n[k] * out + a[k] * right + b[k] * up) as unknown as Vec;
};
const colourAt = (shot: Shot, point: Vec): Colour => at(shot, ...seen(shot, point));
const paint = (face: Face): Colour => [1, 3, 5].map((k) => parseInt(PLASTIC[face].slice(k, k + 2), 16)) as Colour;
const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
/** How light a colour looks, from 0 to 100. */
const lightness = ([r, g, b]: Colour): number => {
  const y = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
};
const strength = (c: Colour): number => 1 - Math.min(...c) / Math.max(...c);
const steps = <T>(count: number, f: (t: number) => T): T[] => Array.from({ length: count + 1 }, (_, i) => f(i / count));

describe.skipIf(!CHROME)('the picture', () => {
  beforeAll(() => draw(CHROME!), 60_000);

  it('shows the openings between the pieces as that side in shadow, not as pale plastic', () => {
    for (const face of FACES) {
      const side = colourAt(straight[face], on(face, 1, 1));
      for (const [right, up] of [[0.47, 0.47], [-0.47, 0.47], [0.47, -0.47], [-0.47, -0.47]]) {
        const opening = colourAt(straight[face], on(face, right, up, 1.3));
        expect(lightness(opening)).toBeLessThan(lightness(side) * 0.75);
        expect(lightness(opening)).toBeGreaterThan(8);
        expect(strength(opening)).toBeGreaterThan(strength(side) * 0.75);
      }
    }
  });

  it('keeps the colour of a side that faces down', () => {
    for (const face of FACES) {
      const colour = colourAt(below[face], on(face, 1, 1));
      expect(lightness(colour)).toBeGreaterThan(lightness(paint(face)) * 0.75);
      expect(strength(colour)).toBeGreaterThan(strength(paint(face)) - 0.1);
    }
  });

  it('has no black in the gaps of a turning layer', () => {
    const data = pixels.get(twisted)!;
    let cube = 0, black = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 255) continue;
      cube++;
      if (lightness([data[i], data[i + 1], data[i + 2]]) < 15) black++;
    }
    expect(cube).toBeGreaterThan(30_000);
    expect(black / cube).toBeLessThan(0.0005);
  });

  it('shades the inside of a piece without a hard line or patches of colour', () => {
    // On top of the middle layer's front right edge piece, over the diagonal between its two coloured sides.
    for (const near of [2.3, 2.5, 2.7]) {
      const across = steps(20, (t) => colourAt(midTurn, [near / 2 + 0.1 - 0.2 * t, 0.5, near / 2 - 0.1 + 0.2 * t]));
      across.slice(1).forEach((colour, i) => colour.forEach((v, k) => expect(Math.abs(v - across[i][k])).toBeLessThan(5)));
      for (const colour of across) expect(lightness(colour)).toBeGreaterThan(50);
    }
  });

  it('draws the seams on top as smooth lines, not as dots', () => {
    for (const [from, to] of [-0.5, 0.5].flatMap((seam) => [-1, 1].flatMap((side) => [[[seam, side * 1.3], [seam, side * 0.75]], [[side * 1.3, seam], [side * 0.75, seam]]]))) {
      const [a, b] = [from, to].map(([x, z]) => seen(usual, [x, 1.5, z]));
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const way = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      // How much darker than its surroundings the seam is, pixel by pixel.
      const dark = steps(Math.floor(length), (t) => {
        const beside = steps(24, (s) => (s - 0.5) * 12).map((off) => lightness(at(usual, a[0] + way[0] * length * t - way[1] * off, a[1] + way[1] * length * t + way[0] * off)));
        return [...beside].sort((x, y) => x - y)[12] - Math.min(...beside);
      });
      const smooth = dark.map((_, i) => dark.slice(Math.max(0, i - 7), i + 8)).map((near) => near.reduce((sum, v) => sum + v, 0) / near.length);
      const uneven = Math.sqrt(dark.reduce((sum, v, i) => sum + (v - smooth[i]) ** 2, 0) / dark.length);
      expect(uneven).toBeLessThan(1.5);
    }
  });

  it('never mirrors a lamp in black pieces', () => {
    for (const shot of black) {
      const data = pixels.get(shot)!;
      let brightest = 0;
      for (let i = 0; i < data.length; i += 4) brightest = Math.max(brightest, lightness([data[i], data[i + 1], data[i + 2]]));
      expect(brightest).toBeGreaterThan(8);
      expect(brightest).toBeLessThan(30);
    }
  });
});
