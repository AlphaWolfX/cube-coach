import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROSS_PIECES, countOf, pairPieces, planFor, turnsIn } from '../src/app/walks';
import { caseIn } from '../src/app/coaches';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { applyTurns, formatTurns } from '../src/cube/state';
import { planCross } from '../src/cross';
import { caseOf } from '../src/lastlayer';
import { seeded } from '../src/review/synthetic';
import type { ItemId, Mode, NextTask, Task } from '../src/training';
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

const settle = () => vi.advanceTimersByTimeAsync(5_000);

/** Practice with the cube in someone's hands. */
async function begin(next: NextTask, wish: { offers?: boolean } = {}) {
  const { training } = await setUp();
  const coached = training.practise({ next, lit: { pieces: CROSS_PIECES }, ...wish });
  const { practice } = coached;
  const hands = new Hands(coached);
  /** The way that's taught from here. */
  const best = () => {
    const { walk } = planFor(practice.task.value!.item, practice.start.value!, hands.state, SOLVING_HOLD, {})!;
    return formatTurns(turnsIn(walk).flatMap(({ turns }) => turns));
  };
  let last = '';
  /** A turn that makes the cross longer, and another one next time. */
  const astray = async () => {
    const length = planCross(hands.state).best;
    for (const turn of ['R', 'F', 'L', 'B', 'D'].filter((side) => side !== last)) {
      last = turn;
      if (planCross(applyTurns(hands.state, turn)).best > length) return hands.turn(turn);
    }
  };
  return { coached, practice, hands, best, astray };
}
const crosses = (item: ItemId, mode: Mode = 'test') => begin(() => ({ item, mode }));

describe('a cross with a coach', () => {
  it('goes on by itself after a good one, which stays in view until the next set-up is begun', async () => {
    const { coached, practice, hands, best } = await crosses('cross:3');
    await hands.setUp();
    expect([coached.needed.value, coached.made.value, coached.lit.value]).toEqual([3, [], { pieces: CROSS_PIECES }]);
    await hands.turn(best());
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

  it('leaves the cube alone for a moment after a result, and between the halves of a double turn', async () => {
    const { coached, practice, hands, best } = await crosses('cross:3');
    expect(coached.next.value).toEqual({ turn: practice.setup.value[0], wait: 0 });
    await hands.setUp();
    await hands.turn(best());
    await settle();
    expect([practice.phase.value, coached.next.value.wait]).toEqual(['setup', 2_000]);
    await hands.turn(practice.setup.value[0].text[0]);
    expect(coached.next.value.wait).toBe(practice.setup.value[0].whole ? 500 : 0);
    // The same for turns that are shown as help.
    await hands.setUp();
    await practice.show();
    for (let hint = practice.hint.value; hint.length; hint = practice.hint.value) {
      if (hint[0].text.endsWith('2')) {
        await hands.turn(hint[0].text[0]);
        expect(coached.next.value).toMatchObject({ turn: { id: hint[0].id, whole: hint[0].text }, wait: 500 });
      }
      await hands.turn(practice.hint.value[0].text);
    }
    expect(practice.phase.value).toBe('done');
  });

  it('forgives a turn that’s taken straight back', async () => {
    const { coached, hands, best } = await crosses('cross:3');
    await hands.setUp();
    await hands.turn('R R L');
    expect(coached.made.value).toEqual(['L2', 'R']);
    await hands.turn("L' R2");
    expect(coached.made.value).toEqual([]);
    await hands.turn(best());
    await vi.advanceTimersByTimeAsync(10);
    expect([coached.story.value!.used, coached.made.value.length]).toEqual([3, 3]);
  });

  it('stays with one that could be shorter, also when the cube drops out, until they go on', async () => {
    const { coached, practice, hands, best, astray } = await crosses('cross:4');
    await hands.setUp();
    const start = hands.state;
    await astray();
    await astray();
    await hands.turn(best());
    await settle();
    expect([practice.phase.value, practice.stays.value, coached.walks.value.length]).toEqual(['done', true, 2]);
    coached.cubeGone();
    coached.cubeState(hands.state);
    await settle();
    expect([practice.phase.value, coached.story.value?.fine]).toEqual(['done', false]);
    practice.again();
    await settle();
    expect([coached.story.value, coached.walks.value, practice.stays.value]).toEqual([null, [], false]);
    await hands.setUp();
    expect([practice.phase.value, hands.state]).toEqual(['ready', start]);
  });

  it('says where to look and what the idea is by itself, and shows the turns when asked', async () => {
    const { coached, practice, hands } = await crosses('cross:4');
    await hands.setUp();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(coached.hint.value).toBeNull();
    await vi.advanceTimersByTimeAsync(4_000);
    const { look, text } = coached.hint.value!;
    expect(look).toMatch(/^Look at/);
    expect(text).not.toBe('');
    expect([practice.hint.value, coached.canShow.value]).toEqual([[], true]);
    await practice.show();
    expect([practice.hint.value.length, coached.canShow.value]).toEqual([4, false]);
    const { walk, done } = coached.shown.value!;
    expect([countOf(walk), done]).toEqual([4, 0]);
    await hands.turn(practice.hint.value[0].text);
    expect([coached.shown.value, coached.hint.value]).toEqual([{ walk, done: 1 }, null]);
    await hands.followHints();
    await settle();
    // Perfect, but not on their own.
    expect(coached.story.value).toMatchObject({ used: 4, fine: true });
    expect([practice.phase.value, coached.walks.value]).toEqual(['done', []]);
  });

  it('leads through a cross with another hint and idea after every turn', async () => {
    const { coached, practice, hands } = await crosses('cross:5');
    await hands.setUp();
    await practice.show(true);
    const said: string[] = [];
    while (practice.hint.value.length) {
      const { look, text } = coached.idea.value!;
      expect(look).toMatch(/^Look at white-/);
      expect(text).not.toBe('');
      said.push(text);
      // Something else first: that's taken back, and then it goes on where it was.
      if (said.length === 2) {
        const wrong = ['R', 'F', 'L', 'B'].find((side) => practice.hint.value.every((turn) => turn.text[0] !== side)) ?? 'D';
        await hands.turn(wrong);
        expect(practice.hint.value[0]).toMatchObject({ text: `${wrong}'`, wrong: true });
        await hands.turn(practice.hint.value[0].text);
        expect(coached.idea.value!.text).toBe(text);
      }
      await hands.turn(practice.hint.value[0].text);
    }
    expect(said).toHaveLength(5);
    said.forEach((text, i) => expect(text).not.toBe(said[i - 1]));
    await vi.advanceTimersByTimeAsync(10);
    // Then it's theirs to do alone.
    expect([coached.last.value!.helped, practice.stays.value]).toEqual([true, true]);
  });

  it('starts over in the middle without looking back', async () => {
    const { coached, practice, hands, astray } = await crosses('cross:4');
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
    const { coached, practice, hands, best, astray } = await crosses('cross:4');
    // One turn too many is good enough.
    do {
      if (practice.phase.value !== 'setup') await vi.advanceTimersByTimeAsync(100);
      await hands.setUp();
      await astray();
      await hands.turn(best());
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

describe('an algorithm with a coach', () => {
  const tasks = (...list: Task[]): NextTask => () => list.shift() ?? null;

  it('says what to see and why it works, then each pattern and what every turn does', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'learn' }, { item: 'pll:T', mode: 'test' }));
    await hands.setUp();
    expect(coached.lit.value).toBeNull();
    const said: (string | undefined)[][] = [];
    while (practice.hint.value.length) {
      const { look, text } = coached.idea.value!;
      said.push([look, text]);
      await hands.turn(practice.hint.value[0].text);
    }
    expect(said.slice(0, 5)).toEqual([
      ['T. Headlights on the left, blocks touching them in front and at the back.', 'The sexy move takes the front-right pair out, the rest puts it back.'],
      ["(R U R' U') sexy move", 'Top to the left: the front-right pair rides along on top.'],
      ["(R U R' U') sexy move", 'Right side down: it goes back without the front-right pair.'],
      ["(R U R' U') sexy move", 'Top to the right: the front-right pair rides along on top.'],
      ["(R' F R2 U') down, front right, flip, right", 'The back-right and front-left pairs come out.'],
    ]);
    said.forEach(([, text], i) => expect(text).not.toBe(said[i - 1]?.[1]));
    expect([practice.phase.value, coached.shown.value!.done, coached.story.value]).toEqual(['done', 14, null]);
    await settle();
    expect([practice.phase.value, coached.shown.value]).toEqual(['setup', null]);
  });

  it('says what to see before the turns, without being asked', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'test' }));
    await hands.setUp();
    expect([coached.shown.value, coached.hint.value, coached.canShow.value]).toEqual([null, null, true]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(coached.hint.value!.text).toMatch(/T\. Headlights on the left/);
    await practice.show();
    expect([coached.shown.value!.done, coached.canShow.value]).toEqual([0, false]);
    await hands.followHints();
    // Nothing to look back on: it goes on by itself.
    expect([practice.stays.value, coached.last.value]).toMatchObject([false, { ok: true, helped: true }]);
    await settle();
    expect(practice.phase.value).toBe('finished');
  });

  it('waits after being led, where they choose how to go on, and doesn’t count it as known', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'test' }), { offers: true });
    await hands.setUp();
    const start = hands.state;
    // Time to choose isn't time to look.
    await vi.advanceTimersByTimeAsync(60_000);
    expect([practice.phase.value, practice.asks.value, practice.hint.value, coached.hint.value]).toEqual(['ready', true, [], null]);
    practice.choice.value = 'led';
    expect(practice.spent.seeing).toBeLessThan(1_000);
    await practice.show(true);
    await hands.followHints();
    await settle();
    expect([practice.phase.value, practice.stays.value, coached.last.value]).toMatchObject(['done', true, { ok: true, helped: true, mode: 'learn' }]);
    practice.again();
    await settle();
    await hands.setUp();
    expect([practice.stays.value, hands.state]).toEqual([false, start]);
  });
});

it('shows a pair the way it goes in, also after turns of their own', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  const { pieces } = coached.lit.value!;
  expect(pieces).toHaveLength(4);
  await hands.turn('D');
  await practice.show();
  // Still the same pair, though it lies another way by now.
  expect(coached.idea.value!.lit.pieces).toEqual(pieces);
  await hands.followHints();
  await vi.advanceTimersByTimeAsync(10);
  expect(coached.story.value).toMatchObject({ used: coached.made.value.length });
  expect(practice.stays.value).toBe(true);
});

it('leads through a pair by what each turn is for: hide one, bring the other over, easy insert', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  await practice.show(true);
  const said: { look?: string; text: string }[] = [];
  while (practice.hint.value.length) {
    said.push(coached.idea.value!);
    await hands.turn(practice.hint.value[0].text);
  }
  expect(said.at(-1)).toMatchObject({ look: 'Easy insert.', text: 'The pair drops in.' });
  said.forEach(({ look, text }, i) => {
    if (!i && !look) return expect(text).toMatch(/^Turn the cube: /);
    expect(look).toMatch(/^(Free them up|Pair them up|Easy insert|White’s up|They don’t match|They’re apart|(The corner’s|The edge is) stuck in a slot)\.$/);
    expect(text).not.toBe(said[i - 1]?.text);
  });
});

it('says how a pair goes on when they’re stuck, and only that', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(coached.hint.value).toBeNull();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(coached.hint.value!.text).not.toBe('');
  expect([practice.hint.value, coached.canShow.value]).toEqual([[], true]);
  await hands.turn('D');
  expect(coached.hint.value).toBeNull();
  await vi.advanceTimersByTimeAsync(3_000);
  expect(coached.hint.value).not.toBeNull();
});

it('leads back from an open side, instead of giving up on the pair', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  const start = hands.state;
  const turns = ['R', 'F', 'L', 'B'].filter((turn) => practice.ahead.every(({ face }) => face !== turn));
  await hands.turn(turns[0]);
  await practice.show();
  expect(practice.phase.value).toBe('turning');
  expect(practice.hint.value[0]).toMatchObject({ text: `${turns[0]}'`, wrong: true });
  await hands.turn(practice.hint.value[0].text);
  expect([hands.state, practice.hint.value[0].wrong]).toEqual([start, false]);
  await hands.followHints();
  expect(practice.last.value).toMatchObject({ ok: true, helped: true });
});

it('names the pair to go for when all four are open, and never shows turns', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'look:pairs', mode: 'test', bpm: 60 }));
  await hands.setUp();
  await vi.advanceTimersByTimeAsync(13_000);
  expect(coached.hint.value!.look).toMatch(/^Go for the \S+ pair\.$/);
  expect(coached.hint.value!.lit.pieces).toHaveLength(4);
  await practice.show();
  expect([coached.canShow.value, practice.hint.value]).toEqual([false, []]);
  await hands.turn('R');
  await vi.advanceTimersByTimeAsync(3_000);
  expect(coached.hint.value!.text).toBe('Bring the white cross back first.');
});

it('starts a line and a dot where they’re one whole case, since two looks do them from any side', async () => {
  for (const item of ['oll:45', 'oll:2'] as const) {
    const { practice, hands } = await begin(() => ({ item, mode: 'test' }));
    for (let i = 0; i < 4; i++) {
      await hands.setUp();
      await hands.turn(formatTurns(algTurns(caseOf(caseIn(item)).algs[0].text, SOLVING_HOLD)));
      expect([item, practice.last.value!.ok]).toEqual([item, true]);
    }
  }
});

it('a pair’s pieces are its corner, its edge and two centres', () => {
  expect(pairPieces('FR')).toEqual(['F', 'R', 'FR', 'UFR']);
});
