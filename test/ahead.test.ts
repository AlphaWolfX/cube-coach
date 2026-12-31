import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ahead, type AheadStart, longestStop, roundSteps } from '../src/app/ahead';
import { open } from '../src/app/coaches';
import type { Practice } from '../src/app/practice';
import { pairPieces } from '../src/app/walks';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, type Turn, applyTurn, applyTurns, formatTurn, formatTurns, parseTurns } from '../src/cube/state';
import { chooseNext, crossDone, waysToSolve, whereNext } from '../src/f2l';
import { type Manner, perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import { ask } from './ask';
import { HELD, setUp } from './practice-bench';

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.spyOn(Math, 'random').mockImplementation(seeded(4));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A cube in the hands of someone who does what the exercise asks. */
class Hands {
  state = SOLVED;
  private readonly practice: Practice;
  constructor(readonly ahead: Ahead) {
    this.practice = ahead.coached.practice;
    ahead.cubeState(this.state);
  }
  /** `first` milliseconds until the first of them. */
  async turn(turns: string, first = 300): Promise<void> {
    let gap = first;
    for (const { face, quarters } of parseTurns(turns)) {
      for (const one of quarters === 2 ? [1, 1] as const : [quarters]) {
        await wait(gap);
        gap = 300;
        const turn: Turn = { face, quarters: one };
        this.state = applyTurn(this.state, turn);
        const now = performance.now();
        this.ahead.cubeTurn({ turn: formatTurn(turn), state: this.state, localTime: now, cubeTime: now });
        await wait(1);
      }
    }
  }
  async setUp(): Promise<void> {
    while (['preparing', 'done'].includes(this.practice.phase.value)) await wait(100);
    while (this.practice.phase.value === 'setup') await this.turn(this.practice.setup.value[0].text, 50);
    await wait(100);
  }
}

describe('looking ahead', () => {
  it('goes through four pairs, with the eyes on the next one, and times what’s between them', async () => {
    const { training, saved } = await setUp();
    const ahead = new Ahead(training.ahead(), { ask, link: HELD });
    const { practice } = ahead.coached;
    const hands = new Hands(ahead);
    await hands.setUp();
    expect([crossDone(hands.state), open(hands.state).length]).toEqual([true, 4]);
    const waits = [900, 1_400, 600];
    const choice = chooseNext(hands.state, SOLVING_HOLD)!;
    expect(ahead.eyes.value).toEqual({ due: choice.slot, watch: choice.next!.slot });
    let pair = choice.slot;
    for (let i = 0; i < 4; i++) {
      const [now, ...then] = waysToSolve(hands.state, pair, SOLVING_HOLD, 1)[0].turns.split(' ');
      await hands.turn(now, i ? waits[i - 1] - 101 : 300);
      const { due, watch } = ahead.eyes.value;
      expect([due, !!watch]).toEqual([pair, i < 3]);
      expect(ahead.lit.value).toEqual(watch ? { pieces: pairPieces(watch), quiet: pairPieces(pair) } : { pieces: pairPieces(pair), quiet: [] });
      await hands.turn(then.join(' '));
      await wait(100);
      expect(open(hands.state)).toHaveLength(3 - i);
      expect(open(hands.state)).not.toContain(pair);
      // It stays in colour until they go on with it.
      if (i < 3) expect(ahead.eyes.value.watch).toBe(pair = watch!);
    }
    expect(ahead.gaps.value).toEqual(waits);
    expect(practice.phase.value).toBe('done');
    // Nobody has to touch the screen for the next cube.
    await wait(2_000);
    expect(practice.phase.value).toBe('setup');
    expect([practice.goes.value, practice.last.value]).toMatchObject([1, { item: 'look:ahead', ok: true }]);
    await vi.waitFor(() => { expect(saved).toHaveBeenCalled(); });
    ahead.cubeGone();
  });

  it('keeps a round at a pace: where they stopped, and a pace that only rises after a round without a stop', async () => {
    const { training } = await setUp();
    const ahead = new Ahead(training.ahead(), { ask, link: HELD });
    const { practice } = ahead.coached;
    const hands = new Hands(ahead);
    /** All four pairs, waiting `before[i]` ahead of pair i and `inside[i]` in the middle of it. Says which pairs went in. */
    const round = async (before: readonly number[] = [], inside: readonly number[] = []) => {
      await hands.setUp();
      const order: string[] = [];
      for (let i = 0; i < 4; i++) {
        // Until its first turn, the pair that goes in next is the one they're watching.
        const pair = (i ? ahead.eyes.value.watch : ahead.eyes.value.due)!;
        const [first, second, ...rest] = waysToSolve(hands.state, pair, SOLVING_HOLD, 1)[0].turns.split(' ');
        await hands.turn(`${first} ${second}`, before[i] ?? 400);
        await hands.turn(rest.join(' '), inside[i] ?? 300);
        await wait(100);
        order.push(pair);
      }
      return order;
    };

    // Before the first turn there's a pace, from how fast they usually turn, and nothing else.
    await hands.setUp();
    const bpm = practice.task.value!.bpm!;
    expect(bpm).toBeCloseTo(training.tempo());
    expect(ahead.round.value).toEqual({ bpm, of: 4, pairs: [], stops: [], began: null });
    expect(roundSteps(ahead.round.value, true)).toMatchObject({ status: 'ready', steps: [{ kind: 'pair', time: null }, {}, {}, {}] });

    // A stop is two and a half beats without a turn: a little under 2.5 seconds here.
    const limit = 150_000 / bpm;
    const order = await round([400, limit + 500, 400, 400], [300, 300, limit + 1_500]);
    const { pairs, stops } = ahead.round.value!;
    expect(pairs.map(({ slot }) => slot)).toEqual(order);
    expect(stops).toMatchObject([{ pair: 1, between: true }, { pair: 2, between: false }]);
    expect(stops[0].ms).toBeGreaterThan(limit + 500);
    expect(stops[0].ms).toBeLessThan(limit + 700);
    expect(longestStop(ahead.round.value!)).toBe(stops[1]);
    // The ring: every pair as long as it took, and pale for as long as they'd stopped.
    const ring = roundSteps(ahead.round.value, false);
    expect(ring.status).toBe('done');
    expect(ring.steps.map(({ thinking }) => thinking)).toEqual([0, stops[0].ms, stops[1].ms, 0]);
    expect(ring.steps.reduce((sum, { time }) => sum + time!, 0)).toBe(pairs[3].at);
    // The go itself says the same, and it isn't a solve.
    expect(practice.last.value).toMatchObject({ item: 'look:ahead', source: 'drill', ok: true, bpm, missed: 2 });

    // Two stops: slower. One: the same again. None: a little faster.
    await hands.setUp();
    const slower = practice.task.value!.bpm!;
    expect(slower).toBeCloseTo(bpm * 0.9);
    await round([400, 150_000 / slower + 300]);
    expect(practice.last.value).toMatchObject({ missed: 1 });
    await hands.setUp();
    expect(practice.task.value!.bpm).toBeCloseTo(slower);
    await round();
    expect([ahead.round.value!.stops, practice.last.value!.missed]).toEqual([[], 0]);
    await hands.setUp();
    expect(practice.task.value!.bpm).toBeCloseTo(slower * 1.025);

    // A round that's given up shows nothing.
    await hands.turn(waysToSolve(hands.state, ahead.eyes.value.due!, SOLVING_HOLD, 1)[0].turns);
    expect(ahead.round.value!.pairs).toHaveLength(1);
    practice.skip();
    await wait(100);
    expect(ahead.round.value).toBeNull();
    ahead.cubeGone();
  });

  it('says where the next pair was, once they’ve looked for it for two seconds', async () => {
    const { training } = await setUp();
    const ahead = new Ahead(training.ahead(), { ask, link: HELD });
    const hands = new Hands(ahead);
    await hands.setUp();
    const { due, watch } = ahead.eyes.value;
    const before = hands.state;
    const [way] = waysToSolve(before, due!, SOLVING_HOLD, 1);
    await hands.turn(way.turns);
    await wait(1_800);
    expect(ahead.missed.value).toBe('');
    await wait(400);
    const { corner, edge, first } = whereNext(before, way, watch!)!;
    expect(ahead.missed.value).toMatch(/^(Corner|Edge|Both) (on top|in the)/);
    expect(ahead.missed.value).toContain((first === 'corner' ? corner : edge).where);
    expect(ahead.lit.value).toEqual({ pieces: pairPieces(watch!) });
    const [next] = waysToSolve(hands.state, watch!, SOLVING_HOLD, 1);
    await hands.turn(next.turns.split(' ')[0]);
    expect(ahead.missed.value).toBe('');
    expect(ahead.gaps.value[0]).toBeGreaterThan(2_400);
    expect(ahead.eyes.value.due).toBe(watch);
    ahead.cubeGone();
  });

  it('begins on a real solve: exactly the turns before the pair, and then the pair', async () => {
    const { training } = await setUp();
    // A cube with four pairs out, of which the first goes in during the turns.
    const state = applyTurns(SOLVED, (await ask('setups', 'look:pairs', SOLVED))[0]);
    const { way, next } = chooseNext(state, SOLVING_HOLD)!;
    // The recording has a half turn as two.
    const first = parseTurns(way.turns).flatMap(({ face, quarters }): Turn[] => (quarters === 2 ? [{ face, quarters: 1 }, { face, quarters: 1 }] : [{ face, quarters }]));
    const start: AheadStart = { state, slot: next!.slot, first };
    const ahead = new Ahead(training.ahead({ start }), { ask, link: HELD, start });
    const { practice } = ahead.coached;
    const hands = new Hands(ahead);
    await hands.setUp();
    expect(hands.state).toBe(state);
    expect(ahead.first).toEqual(way.turns.split(' '));
    expect(ahead.eyes.value).toEqual({ due: null, watch: start.slot });
    // A wrong turn has to be taken back first.
    await hands.turn('B');
    expect(ahead.left.value[0]).toMatchObject({ text: "B'", wrong: true });
    await hands.turn("B'");
    await hands.turn(way.turns);
    expect(ahead.left.value).toEqual([]);
    await hands.turn(waysToSolve(hands.state, start.slot, SOLVING_HOLD, 1)[0].turns, 799);
    expect(ahead.gaps.value).toEqual([800]);
    // The old time and the new one stay until they go on.
    await wait(10_000);
    expect(practice.phase.value).toBe('done');
    practice.again();
    await hands.setUp();
    expect([hands.state, ahead.gaps.value, ahead.left.value.length]).toEqual([state, [], ahead.first.length]);
    ahead.cubeGone();
  });

  it('begins in the last turns of a cross, too', async () => {
    const { training } = await setUp();
    const after = applyTurns(SOLVED, (await ask('setups', 'look:pairs', SOLVED))[0]);
    const first = parseTurns("R F' L");
    const state = applyTurns(after, "L' F R'");
    const start: AheadStart = { state, slot: 'BR', first };
    const ahead = new Ahead(training.ahead({ start }), { ask, link: HELD, start });
    const hands = new Hands(ahead);
    await hands.setUp();
    await hands.turn(formatTurns(first));
    expect(hands.state).toBe(after);
    await wait(2_300);
    expect(ahead.missed.value).toMatch(/^(Corner|Edge|Both) /);
    ahead.cubeGone();
  });
});

describe('what to practise on the pairs', () => {
  /** An app with eight solves of someone who solves like this. */
  const after = async (manner: Manner) => {
    const { store, library, progress, training } = await setUp();
    const random = seeded(7);
    for (let i = 0; i < 8; i++) {
      const start = applyTurns(SOLVED, randomScramble(random));
      const { solve, recording } = perform(start, solution(start, random), random, manner);
      await store.add({ ...solve, id: `solve-${i}`, at: new Date(Date.now() - (8 - i) * 3_600_000).toISOString() }, { ...recording, id: `solve-${i}` });
    }
    await library.reload();
    await vi.waitFor(() => { if (!progress.ready.value) throw new Error('Not yet'); }, { timeout: 25_000 });
    return training;
  };

  it('is looking ahead for whoever takes long to find them, and one at a time for whoever turns too much', async () => {
    const searching = await after({ thinking: { pair: [4_000, 6_000] } });
    expect(searching.isFindingSlow).toBe(true);
    const turning = await after({ speed: 1.6, stuck: 0, thinking: { pair: [300, 700] } });
    expect(turning.isFindingSlow).toBe(false);
    for (const training of [searching, turning]) {
      const aims = training.run('f2l')?.aims ?? [];
      expect(aims.filter(({ why }) => !/^(This pair takes \d+ turns, not \d+|Turn slower, without stops)\.$/.test(why))).toEqual([]);
    }
    expect(turning.run('f2l')!.aims.length).toBeGreaterThan(0);
  });
});
