import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CubePicture } from '../src/app/picture';
import { type Turn, applyTurn } from '../src/cube/state';
import { Film } from '../src/pages/review/film';
import { reviewSolve, slipMoment } from '../src/review';
import type { Highlight } from '../src/view3d';
import { doing } from '../src/review/synthetic';

// A pair put in, taken out, and only put back after the next one.
const { solve, recording } = doing("U R U' R' R U R' L' U2 L R U R'", 300, { 4: 900, 11: 1_500 });
const review = reviewSolve(solve, recording)!;
const wrong = review.steps.findIndex(({ mistake }) => mistake);
const put = review.steps.findIndex(({ slot }) => slot === 'green-orange');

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
  const seen = { states: [] as string[], part: null as [string, number] | null, lit: null as Highlight | null };
  film.on({ show: (state) => { seen.states.push(state); seen.part = null; }, setTurn: (face, progress) => { seen.part = [face, progress]; }, hold: () => {}, highlight: (lit) => { seen.lit = lit; } } as Partial<CubePicture> as CubePicture);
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

  it('plays what was chosen without what came between', () => {
    const film = new Film(review);
    const seen = watch(film);
    film.choose([put, wrong - 1]);
    film.go();
    film.play();
    draw();
    const [first, second] = [review.steps[put], review.steps[wrong - 1]];
    expect(new Set(seen.states)).toEqual(new Set([...review.states.slice(first.from, first.to + 1), ...review.states.slice(second.from, second.to + 1)]));
    // Played again, it begins again.
    film.play();
    draw(100);
    expect(seen.states.at(-1)).toBe(review.states[first.from]);
    film.pause();
  });

  it('opens a mistake just before the turn that went wrong, even if that was in the step before', () => {
    const film = new Film(review);
    const seen = watch(film);
    const { from, to, mistake } = review.steps[wrong];
    expect(mistake!.slip).toBeLessThan(from);
    film.choose([wrong]);
    film.go();
    expect(film.position.value).toBe(slipMoment(review, mistake!));
    film.play();
    draw();
    expect(seen.states).toEqual(expect.arrayContaining(review.states.slice(mistake!.slip, to + 1)));
    expect(film.position.value).toBe(review.steps[wrong].end);
  });

  it('plays slower or faster, and never waits longer than they did', () => {
    const lasts = (speed: number) => {
      const film = new Film(review, () => speed);
      film.on({ show: () => {}, setTurn: () => {}, hold: () => {}, highlight: () => {} } as Partial<CubePicture> as CubePicture);
      film.choose(null);
      film.go();
      film.play();
      const from = now;
      draw();
      expect(film.position.value).toBe(solve.time);
      return now - from;
    };
    const [slowest, usual, fastest] = [0.1, 1, 2].map(lasts);
    expect(fastest / usual).toBeCloseTo(0.5, 1);
    // Every turn takes ten times as long, and all the waiting in between as long as it was.
    const turning = review.moves.reduce((sum, { from, to }) => sum + Math.min(150 * (to - from), review.times[to - 1] - (review.times[from - 1] ?? -1_000)), 0);
    expect(slowest).toBeGreaterThan(usual + 6 * turning);
    expect(slowest).toBeLessThan(usual + 10 * turning);
  });

  it('begins every turn as slowly as it goes on', () => {
    const film = new Film(review, () => 0.1);
    const parts: { turn: string; progress: number }[] = [];
    let states = 0;
    film.on({
      show: () => { states++; }, setTurn: (face, progress) => { parts.push({ turn: `${face} ${states}`, progress: Math.abs(progress) }); }, hold: () => {}, highlight: () => {},
    } as Partial<CubePicture> as CubePicture);
    film.choose(null);
    film.go();
    film.play();
    draw();
    const first = parts.filter(({ turn }, i) => turn !== parts[i - 1]?.turn);
    expect(first.length).toBeGreaterThanOrEqual(review.moves.length);
    // Sixteen milliseconds at a tenth of the speed, of a turn that may be as short as fifty.
    for (const { progress } of first) expect(progress).toBeLessThan(0.04);
  });

  it('listens to the speed while it plays', () => {
    const lasts = (later: number) => {
      let speed = 1;
      const film = new Film(review, () => speed);
      film.choose(null);
      film.go();
      film.play();
      const from = now;
      draw(1_600);
      speed = later;
      draw();
      return now - from - 1_600;
    };
    expect(lasts(2) / lasts(1)).toBeCloseTo(0.5, 1);
  });

  it('goes one turn on and one back, without the waiting', () => {
    const film = new Film(review);
    const seen = watch(film);
    film.choose(null);
    film.go();
    const state = () => { draw(); return seen.states.at(-1); };
    review.moves.slice(0, 5).forEach(({ to }) => {
      expect(film.step(1)).toBe(review.steps.findIndex((step) => step.from < to && to <= step.to));
      expect(state()).toBe(review.states[to]);
      expect(seen.part).toBeNull();
    });
    // A quick finger gets as far as a slow one.
    for (let i = 0; i < 3; i++) film.step(-1);
    expect(state()).toBe(review.states[review.moves[1].to]);
    film.step(1);
    film.step(1);
    expect(state()).toBe(review.states[review.moves[3].to]);
    // There's nothing before the first turn, or after the last.
    for (let i = 0; i < 9; i++) film.step(-1);
    expect(state()).toBe(review.states[0]);
    expect(film.step(-1)).toBeNull();
    film.go(solve.time);
    expect(film.step(1)).toBeNull();
  });

  it('goes along with a finger from step to step and back, and says so once for each', () => {
    const film = new Film(review);
    film.choose([put]);
    expect([put, put + 1, put + 1, put, put].map((step) => film.reach(step))).toEqual([false, true, false, true, false]);
    expect(film.steps.value).toEqual([put]);
    film.choose(null);
    expect([film.reach(put), film.steps.value]).toEqual([false, null]);
  });

  it('keeps only the pieces in colour that a step on its own is about', () => {
    const film = new Film(review);
    const seen = watch(film);
    film.choose([put]);
    expect(seen.lit!.pieces).toHaveLength(4);
    film.choose([put, put + 1]);
    expect(seen.lit).toBeNull();
  });

  it('holds a layer part of the way under a finger, and lets it fall into place', () => {
    const film = new Film(review);
    const seen = watch(film);
    const [at, next] = [review.times[1], review.times[2]];
    const turned = (turn: Turn) => applyTurn(review.states[2], turn);
    for (const share of [0.25, 0.8]) {
      film.scrub(at + (next - at) * share);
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
