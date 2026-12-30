import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseTurn } from '../src/cube/state';
import { CubeView } from '../src/view3d';

vi.mock('../src/view3d/stage', () => { throw new Error('No graphics card here'); });
afterEach(() => { vi.unstubAllGlobals(); });

/** Just enough of a page for the plain cube, which needs no graphics card. */
function page() {
  const drawn: string[] = [];
  const frames: ((time: number) => void)[] = [];
  let see: (entries: { isIntersecting: boolean }[]) => void = () => {};
  const element = () => ({
    style: {}, clientWidth: 100, clientHeight: 100, append() {}, addEventListener() {}, setAttribute() {}, hasAttribute: () => true, replaceWith() {}, remove() {},
    set innerHTML(html: string) { drawn.push(html); },
  });
  class Observer { observe(): void {} disconnect(): void { see = () => {}; } }
  vi.stubGlobal('document', { createElement: element, addEventListener() {}, hidden: false });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} });
  vi.stubGlobal('IntersectionObserver', class extends Observer { constructor(callback: typeof see) { super(); see = callback; } });
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return {
    host: element() as unknown as HTMLElement, drawn,
    leave: () => see([{ isIntersecting: false }]),
    frame: () => { for (const callback of frames.splice(0)) callback(performance.now()); },
  };
}

describe('the cube on a page', () => {
  it('draws again after sliding in, although the browser last saw it outside the screen', async () => {
    const { host, drawn, leave, frame } = page();
    const view = new CubeView(host, { drag: false });
    await view.ready;
    leave();
    frame();
    const before = drawn.length;
    view.turn(parseTurn('R'));
    frame();
    expect(drawn).toHaveLength(before);
    // The page knows better.
    view.rest(false);
    leave();
    frame();
    expect(drawn.length).toBeGreaterThan(before);
  });
});
