import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachFor } from '../src/app/coaches';
import type { BorrowedPicture } from '../src/app/picture';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurn } from '../src/cube/state';
import { SLOTS, caseOf as pairCaseOf } from '../src/f2l';
import { caseOf, readyState } from '../src/lastlayer';
import { LessonPlayer, caseLesson, choicesFor, onlyAbout } from '../src/pages/train/lessons';
import type { Attempt } from '../src/training';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** What a cube on screen would show by now. */
function picture() {
  const shown = { state: SOLVED, lit: {} as unknown, front: 'F' };
  const borrowed = {
    show: (state: string) => { shown.state = state; },
    turn: (turn: Parameters<typeof applyTurn>[1]) => { shown.state = applyTurn(shown.state, turn); },
    setHold: (hold: { front: string }) => { shown.front = hold.front; },
    highlight: (lit: unknown) => { shown.lit = lit; },
    lookAt: () => {},
  } as unknown as BorrowedPicture;
  return { shown, borrowed };
}
const solvedWith = (alg: string, from: string) => algTurns(alg, SOLVING_HOLD).reduce(applyTurn, from);

describe('a lesson', () => {
  const lesson = caseLesson('pll:T', {});
  const start = readyState(caseOf('T'));

  it('plays to the end, leaves the solved cube there for a moment, and shows the case again', () => {
    const { shown, borrowed } = picture();
    const player = new LessonPlayer(borrowed, lesson);
    expect([shown.state, shown.lit, player.at.value]).toEqual([start, lesson.spot, null]);
    player.toggle();
    expect([shown.lit, player.at.value, player.playing.value]).toEqual([lesson.lit, 0, true]);
    while (player.playing.value) vi.advanceTimersByTime(100);
    expect([shown.state, player.at.value]).toEqual([solvedWith("R U R' U' R' F R2 U' R' U' R U R' F'", start), 14]);
    vi.advanceTimersByTime(2_000);
    expect([shown.state, shown.lit, player.at.value]).toEqual([start, lesson.spot, null]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plays one chunk from the right place, and goes on from there', () => {
    const { shown, borrowed } = picture();
    const player = new LessonPlayer(borrowed, lesson);
    player.chunk(1);
    expect(shown.state).toBe(solvedWith("R U R' U'", start));
    while (player.playing.value) vi.advanceTimersByTime(100);
    expect(shown.state).toBe(solvedWith("R U R' U' R' F R2 U' R' U'", start));
    player.toggle();
    vi.advanceTimersByTime(700);
    player.toggle();
    const { state } = shown;
    expect(state).not.toBe(solvedWith("R U R' U' R' F R2 U' R' U'", start));
    vi.advanceTimersByTime(10_000);
    // Stopped is stopped, and nothing waits any longer.
    expect([shown.state, player.playing.value, vi.getTimerCount()]).toEqual([state, false, 0]);
  });

  it('explains only the algorithm the reason was written for', () => {
    const own = "R2 U R2 U' R2 U' D R2 U' R2 U R2 D'";
    expect(lesson.why).toHaveLength(1);
    expect(caseLesson('pll:T', { 'pll:T': own }).why).toEqual([]);
  });
});

describe('choosing an algorithm', () => {
  const training = (preferred: Record<string, string>, goes: Partial<Attempt>[] = []) =>
    ({ preferred: { value: preferred }, goesAt: () => goes }) as unknown as Parameters<typeof choicesFor>[0];

  it('keeps the order of the list, whichever is chosen', () => {
    const { all, chosen } = choicesFor(training({}), 'pll:T');
    expect(chosen).toBe(all[0].key);
    const other = choicesFor(training({ 'pll:T': all[2].key }), 'pll:T');
    expect([other.all.map(({ key }) => key), other.chosen]).toEqual([all.map(({ key }) => key), all[2].key]);
  });
});

describe('what stays in colour', () => {
  it('is only what’s practised, if that isn’t the whole cube', async () => {
    const pair = 'f2l:top-front/right-r';
    const state = await coachFor(pair).start(pair);
    const slot = SLOTS.find((one) => pairCaseOf(state, one) === 'top-front/right-r')!;
    expect(onlyAbout(pair, state)?.pieces).toEqual([`U${slot}`, slot, ...slot]);
    expect(onlyAbout('cross:4', SOLVED)?.pieces).toHaveLength(9);
    expect(onlyAbout('pll:T', readyState(caseOf('T')))).toBeNull();
  });
});
