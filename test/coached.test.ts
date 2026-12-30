import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CubeListener } from '../src/app/link';
import { CROSS_PIECES, pairPieces } from '../src/app/walks';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurns, parseTurns } from '../src/cube/state';
import { Coached } from '../src/pages/train/coached';
import type { NextTask } from '../src/training';
import { seeded } from '../src/review/synthetic';
import { ask } from './ask';
import { Hands, setUp } from './practice-bench';

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.spyOn(Math, 'random').mockImplementation(seeded(2));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A cross trainer with the cube in someone's hands. Its first set-ups can be given. */
async function crosses(next: NextTask) {
  const { training } = await setUp();
  const link = { state: signal(SOLVED), hold: signal(SOLVING_HOLD), asked: signal(SOLVING_HOLD) };
  const coached = new Coached({
    app: { link } as never, training, next, before: CROSS_PIECES, pieces: () => CROSS_PIECES,
    plan: (_, state, hold) => ask('crossPlan', state, hold), story: (made, hold) => ask('crossStory', made, hold),
  });
  const listener: CubeListener = {
    cubeState: (state) => { link.state.value = state; coached.cubeState(state); },
    cubeTurn: (move) => { link.state.value = move.state; coached.cubeTurn(move); },
    cubeTilt() {}, cubeGone: () => coached.cubeGone(),
  };
  const { practice } = coached;
  const hands = new Hands(practice, listener);
  const best = async () => (await ask('crossPlan', hands.state, SOLVING_HOLD))!.walk.turns.join(' ');
  let last = '';
  /** A turn that makes the cross longer, and another one next time. */
  const astray = async () => {
    const length = parseTurns(await best()).length;
    for (const turn of ['R', 'F', 'L', 'B', 'D'].filter((side) => side !== last)) {
      last = turn;
      if ((await ask('planCross', applyTurns(hands.state, turn))).best > length) return hands.turn(turn);
    }
  };
  const settle = () => vi.advanceTimersByTimeAsync(5_000);
  return { training, coached, practice, hands, listener, best, astray, settle };
}

describe('a cross with a coach', () => {
  it('goes on by itself after a good one, which stays in view until the next set-up is begun', async () => {
    const { coached, practice, hands, best, settle } = await crosses(() => ({ item: 'cross:3', mode: 'test' }));
    await hands.setUp();
    expect([coached.needed.value, coached.made.value, coached.pieces.value]).toEqual([3, [], CROSS_PIECES]);
    await hands.turn(await best());
    expect(coached.made.value).toHaveLength(3);
    await settle();
    expect(practice.phase.value).toBe('setup');
    expect(coached.story.value).toMatchObject({ best: 3, used: 3, fine: true });
    const [due] = practice.setup.value;
    // Playing with the cube isn't beginning.
    await hands.turn(due.text[0] === 'U' ? 'D' : 'U');
    expect(coached.story.value).not.toBeNull();
    while (coached.story.value) await hands.turn(practice.setup.value[0].text);
    expect(practice.phase.value).toMatch(/setup|ready/);
  });

  it('stays with one that could be shorter, also when the cube drops out, until they go on', async () => {
    const { coached, practice, hands, listener, best, astray, settle } = await crosses(() => ({ item: 'cross:4', mode: 'test' }));
    await hands.setUp();
    const start = hands.state;
    await astray();
    await astray();
    await hands.turn(await best());
    await settle();
    expect([practice.phase.value, practice.stays.value, coached.walks.value.length]).toEqual(['done', true, 2]);
    listener.cubeGone();
    listener.cubeState(hands.state, '');
    await settle();
    expect([practice.phase.value, coached.story.value?.fine]).toEqual(['done', false]);
    practice.again();
    await settle();
    expect([coached.story.value, coached.walks.value, practice.stays.value]).toEqual([null, [], false]);
    await hands.setUp();
    expect([practice.phase.value, hands.state]).toEqual(['ready', start]);
  });

  it('gives hints one at a time, and turns only when asked', async () => {
    const { coached, practice, hands, settle } = await crosses(() => ({ item: 'cross:4', mode: 'test' }));
    await hands.setUp();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([practice.hint.value, coached.nextHint.value]).toEqual([[], 'Hint']);
    await coached.giveHint();
    expect(coached.hint.value!.text).toMatch(/^Look at/);
    expect(coached.nextHint.value).toBe('The idea');
    await coached.giveHint();
    const idea = coached.hint.value!.text;
    expect(coached.nextHint.value).toBe('The turns');
    await coached.giveHint();
    expect([practice.hint.value.length, coached.nextHint.value, coached.reason.value]).toEqual([4, null, idea]);
    await hands.followHints();
    await settle();
    // Perfect, but not on their own.
    expect(coached.story.value).toMatchObject({ used: 4, fine: true });
    expect([practice.phase.value, coached.walks.value]).toEqual(['done', []]);
  });

  it('starts over in the middle without looking back', async () => {
    const { coached, practice, hands, astray, settle } = await crosses(() => ({ item: 'cross:4', mode: 'test' }));
    await hands.setUp();
    const start = hands.state;
    await astray();
    practice.again();
    await settle();
    expect([practice.stays.value, coached.story.value]).toEqual([false, null]);
    await hands.setUp();
    expect(hands.state).toBe(start);
  });

  it('plays part of a good one when asked, and waits meanwhile', async () => {
    const { coached, practice, hands, best, astray, settle } = await crosses(() => ({ item: 'cross:4', mode: 'test' }));
    // One turn too many is good enough.
    do {
      if (practice.phase.value !== 'setup') await vi.advanceTimersByTimeAsync(100);
      await hands.setUp();
      await astray();
      await hands.turn(await best());
      await settle();
      if (!coached.story.value?.fine) practice.skip();
    } while (!coached.story.value?.better);
    coached.look(coached.story.value.better);
    expect([practice.stays.value, coached.walks.value]).toEqual([true, [coached.story.value.better]]);
    practice.skip();
    await settle();
    expect([practice.stays.value, coached.story.value]).toEqual([false, null]);
  });
});

it('a pair’s pieces are its corner, its edge and two centres', () => {
  expect(pairPieces('FR')).toEqual(['F', 'R', 'FR', 'UFR']);
});
