import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, type Rollup } from 'vite';
import { SOLVED, applyTurns } from '../src/cube/state';
import type { create, CubeRenderer } from '../src/view3d/raytrace/index';

/**
 * Draws in a real browser, so it needs Playwright with Chromium. That isn't one
 * of the project's packages; without it these tests are skipped.
 */
interface Page {
  evaluate<T, A>(run: (arg: A) => T | Promise<T>, arg?: A): Promise<T>;
  addScriptTag(o: { content: string }): Promise<unknown>;
  on(event: 'pageerror', heard: (e: Error) => void): void;
}
interface Browser { newPage(o: object): Promise<Page>; close(): Promise<void> }
const playwright = (() => {
  try {
    return createRequire(import.meta.url)('playwright') as { chromium: { launch(o: object): Promise<Browser> } };
  } catch {
    return null;
  }
})();

declare global {
  interface Window {
    raytrace: { create: typeof create };
    cube: CubeRenderer;
    fresh(): void;
    still(): Promise<string>;
  }
}

const SIZE = 90;
const POSE = { state: applyTurns(SOLVED, "R2 F' U2 L D2 B' R U' F2 D L2 B"), hold: { x: 0.35, y: -0.2, z: 0.1, w: 0.91 } };

describe.skipIf(!playwright)('the traced cube, drawn', () => {
  let browser: Browser;
  let page: Page;
  const errors: string[] = [];

  beforeAll(async () => {
    const [{ output }] = await build({
      configFile: false,
      logLevel: 'silent',
      build: { write: false, lib: { entry: 'src/view3d/raytrace/index.ts', formats: ['iife'], name: 'raytrace' } },
    }) as Rollup.RollupOutput[];
    browser = await playwright!.chromium.launch({
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    });
    page = await browser.newPage({ viewport: { width: 300, height: 300 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addScriptTag({ content: `${output[0].code};window.raytrace=raytrace;` });
    await page.evaluate((size) => {
      let canvas: HTMLCanvasElement;
      window.fresh = () => {
        canvas?.remove();
        canvas = document.createElement('canvas');
        canvas.style.cssText = `display:block;width:${size}px;height:${size}px`;
        document.body.append(canvas);
        // Keep the last picture, so it can be read back.
        const get = canvas.getContext;
        canvas.getContext = function (this: HTMLCanvasElement, kind: string, o: object) {
          return get.call(this, kind as 'webgl2', { ...o, preserveDrawingBuffer: true });
        } as typeof canvas.getContext;
        window.cube = window.raytrace.create(canvas, { quality: 'light', wide: false });
      };
      const next = () => new Promise(requestAnimationFrame);
      window.still = async () => {
        for (let same = 0, before = -1; same < 3;) {
          await next();
          const { frames } = window.cube.stats();
          same = frames === before ? same + 1 : 0;
          before = frames;
        }
        return canvas.toDataURL();
      };
      window.fresh();
    }, SIZE);
  }, 180_000);

  afterAll(async () => { await browser?.close(); });

  it('depends only on the state, angle and turn, never on what came before', async () => {
    const [straight, between, after, played] = await page.evaluate(async ({ state, hold }) => {
      const pose = () => {
        cube.show(state);
        cube.highlight(null);
        cube.hold(hold);
        cube.setTurn('R', 0.4);
        return still();
      };
      const { cube, still } = window;
      const first = await pose();

      cube.setTurn('R', 0);
      cube.highlight(['UF', 'U', 'DBL']);
      for (const [face, quarters] of [['R', 1], ['L', 3], ['F', 2], ['U', 1], ['B', 1], ['U', 3]] as const) cube.turn({ face, quarters });
      cube.hold({ x: 0, y: 1, z: 0, w: 0.2 });
      await still();
      cube.setTurn('D', -0.7);
      cube.setHold({ up: 'R', front: 'B' });
      const other = await still();
      const second = await pose();

      // And reached by turning there, not by jumping.
      cube.setTurn('R', 0);
      cube.turn({ face: 'F', quarters: 1 });
      cube.turn({ face: 'F', quarters: 3 });
      cube.turn({ face: 'B', quarters: 1 });
      cube.turn({ face: 'B', quarters: 3 });
      await still();
      cube.setTurn('R', 0.4);
      return [first, other, second, await still()];
    }, POSE);
    expect(straight.length).toBeGreaterThan(3000);
    expect(between === straight).toBe(false);
    expect(after === straight).toBe(true);
    expect(played === straight).toBe(true);
  }, 120_000);

  it('gives the same picture from a new start', async () => {
    const [a, b] = await page.evaluate(async ({ state, hold }) => {
      const { still } = window;
      const pose = () => { window.cube.show(state); window.cube.hold(hold); window.cube.setTurn('R', 0); return still(); };
      const used = await pose();
      window.cube.dispose();
      window.fresh();
      return [used, await pose()];
    }, POSE);
    expect(a === b).toBe(true);
  }, 120_000);

  it('glides to a hold that is exactly upside down, then stops', async () => {
    const { arrived, straight, idle } = await page.evaluate(async ({ state }) => {
      const { cube, still } = window;
      cube.show(state);
      cube.setHold({ up: 'U', front: 'F' });
      const expected = await still();
      cube.setHold({ up: 'D', front: 'F' });
      await still();
      cube.hold({ x: 0, y: 0, z: 0, w: 1 });
      const stopped = await Promise.race([still(), new Promise<string>((r) => setTimeout(r, 15_000, 'never stopped'))]);
      const before = cube.stats().frames;
      await new Promise((r) => setTimeout(r, 200));
      return { arrived: stopped, straight: expected, idle: cube.stats().frames - before };
    }, POSE);
    expect(arrived.slice(0, 40)).toBe(straight.slice(0, 40));
    expect(arrived === straight).toBe(true);
    expect(idle).toBe(0);
  }, 60_000);

  it('ends on the same picture however awkwardly it got there, and draws no more', async () => {
    const results = await page.evaluate(async ({ state }) => {
      const { cube, still } = window;
      const s = Math.SQRT1_2;
      const pairs = [
        [{ x: 1, y: 0, z: 0, w: 0 }, { x: 0, y: 1, z: 0, w: 0 }], [{ x: 0, y: 0, z: 1, w: 0 }, { x: 0, y: 0, z: 0, w: -1 }],
        [{ x: s, y: s, z: 0, w: 0 }, { x: 0, y: 0, z: s, w: s }], [{ x: s, y: 0, z: 0, w: s }, { x: -s, y: 0, z: 0, w: s }],
      ];
      const out: { same: boolean; idle: number }[] = [];
      for (const [from, to] of pairs) {
        cube.show(state);
        cube.hold(from);
        await still();
        cube.hold(to);
        cube.turn({ face: 'R', quarters: 2 });
        await new Promise(requestAnimationFrame);
        cube.turn({ face: 'L', quarters: 2 });
        cube.turn({ face: 'R', quarters: 2 });
        cube.turn({ face: 'L', quarters: 2 });
        const played = await still();
        const { frames } = cube.stats();
        await new Promise((r) => setTimeout(r, 100));
        const idle = cube.stats().frames - frames;
        cube.setHold({ up: 'F', front: 'R' });
        await still();
        cube.show(state);
        cube.hold(to);
        out.push({ same: played === await still(), idle });
      }
      return out;
    }, POSE);
    for (const result of results) expect(result).toEqual({ same: true, idle: 0 });
  }, 120_000);

  it('draws only when something changes, and shows each change', async () => {
    const { idle, pictures } = await page.evaluate(async ({ state }) => {
      const { cube, still } = window;
      const taken: string[] = [];
      cube.show(state);
      cube.setHold({ up: 'U', front: 'F' });
      taken.push(await still());
      const before = cube.stats().frames;
      await new Promise((r) => setTimeout(r, 200));
      const drawn = cube.stats().frames - before;
      cube.highlight(['UF', 'U']);
      taken.push(await still());
      cube.highlight(null);
      cube.setTurn('U', 0.5);
      taken.push(await still());
      cube.setTurn('U', 0);
      cube.turn({ face: 'U', quarters: 1 });
      taken.push(await still());
      cube.turn({ face: 'U', quarters: 3 });
      taken.push(await still());
      return { idle: drawn, pictures: taken };
    }, POSE);
    expect(idle).toBe(0);
    expect(pictures[4] === pictures[0]).toBe(true);
    expect(new Set(pictures).size).toBe(4);
    expect(errors).toEqual([]);
  }, 120_000);
});
