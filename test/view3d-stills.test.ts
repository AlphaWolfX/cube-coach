import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SOLVED, applyTurns } from '../src/cube/state';
import type { Picture } from '../src/view3d/painter';
import { posesOf } from '../src/view3d/pieces';
import { still } from '../src/view3d/stills';

/** Stands in for the real renderer: its picture is a number of its own. */
const drawn: Picture[] = [];
vi.mock('../src/view3d/stage', () => ({
  loadModel: async () => ({}),
  Stage: class {
    lost = false;
    canvas = { toDataURL: () => `data:image/png;base64,${drawn.length}` };
    resize(): void {}
    draw(picture: Picture): void { drawn.push(picture); }
    dispose(): void {}
  },
}));

const states = Array.from({ length: 340 }, (_, i) => {
  const digits = [i % 4, (i >> 2) % 4, (i >> 4) % 4, (i >> 6) % 4, i >> 8];
  return applyTurns(SOLVED, digits.flatMap((n, k) => (n ? [['R', 'U', 'F', 'L', 'D'][k] + ['', '2', "'"][n - 1]] : [])).join(' '));
});

describe('still pictures', () => {
  beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => ({}) });
    vi.stubGlobal('devicePixelRatio', 3);
  });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('hands out pictures that nothing can take back, however many there are', async () => {
    const taken = vi.spyOn(URL, 'revokeObjectURL');
    const images = await Promise.all(states.map((state) => still({ state })));
    expect(new Set(states).size).toBe(states.length);
    expect(new Set(images).size).toBe(states.length);
    for (const image of images) expect(image).toMatch(/^data:/);
    expect(taken).not.toHaveBeenCalled();
    drawn.forEach(({ pieces }, i) => expect(pieces).toEqual(posesOf(states[i])));
  });

  it('draws the same picture once', async () => {
    const before = drawn.length;
    const [a, b] = await Promise.all([still({ state: states[339] }), still({ state: states[339] })]);
    expect(a).toBe(b);
    expect(drawn.length).toBe(before);
  });

  it('fails for a piece that does not exist, without spoiling the next one', async () => {
    const wrong = still({ state: SOLVED, highlight: { pieces: ['UX'] } });
    const right = still({ state: SOLVED, highlight: { pieces: ['UB'] } });
    await expect(wrong).rejects.toThrow('UX');
    expect(await right).toMatch(/^data:image\/png/);
  });
});
