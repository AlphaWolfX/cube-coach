import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CubePicture } from '../src/app/picture';
import { partsOf, placeAt } from '../src/app/steps';
import { type Turn, applyTurn } from '../src/cube/state';
import { Film } from '../src/pages/review/film';
import { reviewSolve } from '../src/review';
import { doing } from '../src/review/synthetic';

// A pair put in, taken out, and only put back after the next one.
const { solve, recording } = doing("U R U' R' R U R' L' U2 L R U R'", 300, { 4: 900 });
const review = reviewSolve(solve, recording)!;
const twice = review.steps.findIndex(({ redone }) => redone);

let frames: ((now: number) => void)[] = [];
let now = 0;
/** Draws until nothing moves any more, at most this long. */
function draw(ms = 60_000): void {
  for (const end = now + ms; frames.length && now < end;) {
    now += 16;
    for (const frame of frames.splice(0)) frame(now);
  }
}

beforeEach(() => {
  [frames, now] = [[], 0];
  vi.stubGlobal('requestAnimationFrame', (frame: (now: number) => void) => frames.push(frame));
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** What the cube shows, and every state on the way. */
function watch(film: Film) {
  const seen = { states: [] as string[], part: null as [string, number] | null };
  film.on({ show: (state) => { seen.states.push(state); seen.part = null; }, setTurn: (face, progress) => { seen.part = [face, progress]; }, hold: () => {} } as Partial<CubePicture> as CubePicture);
  return seen;
}

describe('the film of a solve', () => {
  it('plays every turn, and stops by itself', () => {
    const film = new Film(review);
    const seen = watch(film);
    film.choose(null);
    film.go();
    film.play();
    expect(film.playing.value).toBe(true);
    draw();
    expect(film.playing.value).toBe(false);
    expect(film.position.value).toBe(solve.time);
    const each = seen.states.filter((state, i) => state !== seen.states[i - 1]);
    expect(each).toEqual(review.states);
    expect(frames).toEqual([]);
  });

  it('plays both goes at a pair without what came between them', () => {
    const film = new Film(review);
    const seen = watch(film);
    film.choose([twice]);
    film.go();
    film.play();
    draw();
    const [first, second] = review.steps[twice].goes;
    expect(new Set(seen.states)).toEqual(new Set([...review.states.slice(first.from, first.to + 1), ...review.states.slice(second.from, second.to + 1)]));
    // Played again, it begins again.
    film.play();
    draw(100);
    expect(seen.states.at(-1)).toBe(review.states[first.from]);
    film.pause();
  });

  it('holds a layer part of the way under a finger, and lets it fall into place', () => {
    const film = new Film(review);
    const seen = watch(film);
    const [at, next] = [review.times[1], review.times[2]];
    const turned = (turn: Turn) => applyTurn(review.states[2], turn);
    for (const share of [0.25, 0.8]) {
      film.scrub(placeAt(partsOf(review), at + (next - at) * share));
      expect(seen.states.at(-1)).toBe(review.states[2]);
      expect(seen.part![0]).toBe(review.turns[2].face);
      expect(Math.abs(seen.part![1])).toBeCloseTo(share, 1);
      film.letGo();
      draw();
      expect(seen.part).toBeNull();
      expect(seen.states.at(-1)).toBe(share < 0.5 ? review.states[2] : turned(review.turns[2]));
    }
  });
});
