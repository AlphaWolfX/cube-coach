import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROSS_PIECES, countOf, pairPieces, planFor, turnsIn } from '../src/app/walks';
import { spokenText, spokenTurn } from '../src/app/bites';
import type { Coached } from '../src/app/coached';
import { caseIn } from '../src/app/coaches';
import type { Cues } from '../src/cues';
import { SOLVING_HOLD, algTurns, heldText } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns, isSolved } from '../src/cube/state';
import { planCross } from '../src/cross';
import { caseOf } from '../src/lastlayer';
import { HANDLES } from '../src/lastlayer/handles';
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
  const { training, cues } = await setUp();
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
  return { coached, practice, hands, best, astray, cues };
}
/** The turns from here, as they're taught: in cube names, one at a time. */
const waysOn = ({ state }: Hands): string[] =>
  turnsIn(planFor('cross:4', state, state, SOLVING_HOLD, {})!.walk).map(({ turns }) => formatTurns(turns));
/** The turn that's due of those in view, as it's written. */
const due = ({ alg: { value } }: Coached, alg = value!) => alg.patterns.flat()[alg.done];
/** The turns of a pattern, in cube names. */
const cube = (text: string) => formatTurns(algTurns(text, SOLVING_HOLD));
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

  it('goes on soon after a good one, and leaves the cube alone between the halves of a double turn', async () => {
    const { coached, practice, hands, best } = await crosses('cross:3');
    expect(coached.next.value).toEqual({ turn: practice.setup.value[0], wait: 0 });
    await hands.setUp();
    await hands.turn(best());
    await vi.advanceTimersByTimeAsync(700);
    expect(practice.phase.value).toBe('done');
    await vi.advanceTimersByTimeAsync(300);
    expect([practice.phase.value, coached.next.value]).toEqual(['setup', { turn: practice.setup.value[0], wait: 0 }]);
    await hands.turn(practice.setup.value[0].text[0]);
    expect(coached.next.value.wait).toBe(practice.setup.value[0].whole ? 500 : 0);
    // The same for turns that are shown as help.
    await hands.setUp();
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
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

  it('says nothing for as long as it takes to plan, and goes on with every turn that follows it', async () => {
    const { coached, practice, hands } = await crosses('cross:7');
    await hands.setUp();
    const plan = waysOn(hands);
    await vi.advanceTimersByTimeAsync(13_900);
    expect([coached.hint.value, coached.lit.value]).toEqual([null, { pieces: CROSS_PIECES }]);
    await vi.advanceTimersByTimeAsync(200);
    expect(coached.hint.value).toMatchObject({ look: '', text: expect.stringMatching(/./) });
    // Nobody asked for the turns.
    expect([practice.hint.value, coached.alg.value]).toEqual([[], null]);
    // The light never goes off in between.
    const said: (string | undefined)[] = [];
    const stop = coached.hint.subscribe((hint) => { said.push(hint?.text); });
    for (const turn of plan.slice(0, 4)) await hands.turn(turn);
    stop();
    expect(new Set(said).size).toBeGreaterThan(2);
    expect(said.every(Boolean)).toBe(true);
    // Something else: then they get the time again.
    await hands.turn('R L');
    expect(coached.hint.value).toBeNull();
    await vi.advanceTimersByTimeAsync(2_900);
    expect(coached.hint.value).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(coached.hint.value!.text).not.toBe('');
  });

  it('shows the turns when asked, and then it’s theirs to do alone', async () => {
    const { coached, practice, hands } = await crosses('cross:4');
    await hands.setUp();
    const start = hands.state;
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    expect(practice.hint.value).toHaveLength(4);
    const { walk, done } = coached.shown.value!;
    expect([countOf(walk), done]).toEqual([4, 0]);
    await hands.turn(practice.hint.value[0].text);
    expect([coached.shown.value, coached.hint.value]).toEqual([{ walk, done: 1 }, null]);
    await hands.followHints();
    // It stays, and the way back begins by itself.
    expect(coached.summary.value).toMatchObject({ item: 'cross:4', walk, lit: { pieces: CROSS_PIECES } });
    await vi.advanceTimersByTimeAsync(1_900);
    expect([practice.phase.value, coached.next.value.turn]).toEqual(['done', undefined]);
    await vi.advanceTimersByTimeAsync(200);
    expect([practice.phase.value, coached.next.value.turn]).toEqual(['setup', practice.setup.value[0]]);
    expect(coached.summary.value).not.toBeNull();
    // Another turn is where they are now, not a mistake.
    await hands.turn(practice.setup.value[0].text[0] === 'U' ? 'D' : 'U');
    await vi.advanceTimersByTimeAsync(10);
    expect([coached.summary.value === null, practice.setup.value[0].wrong ?? false]).toEqual([false, false]);
    await hands.turn(practice.setup.value[0].text);
    expect(coached.summary.value).toBeNull();
    await hands.setUp();
    expect([hands.state, practice.hint.value]).toEqual([start, []]);
  });

  it('leads through a cross with another thought and light after every turn', async () => {
    const { coached, practice, hands } = await crosses('cross:5');
    await hands.setUp();
    await practice.show(true);
    const said: string[] = [];
    const all = coached.alg.value!.patterns;
    while (practice.hint.value.length) {
      const { look, text } = coached.idea.value!;
      expect(look).toBe('');
      expect(text).not.toBe('');
      // All of it stays in view, and the one that's due is the one on the cube.
      expect([coached.alg.value!.patterns, due(coached)]).toEqual([all, heldText(SOLVING_HOLD, practice.hint.value[0].text)]);
      said.push(text);
      // Something else first: that's taken back, and then it goes on where it was.
      if (said.length === 2) {
        const wrong = ['R', 'F', 'L', 'B'].find((side) => practice.hint.value.every((turn) => turn.text[0] !== side)) ?? 'D';
        await hands.turn(wrong);
        expect(practice.hint.value[0]).toMatchObject({ text: `${wrong}'`, wrong: true });
        expect(coached.alg.value!.patterns).toEqual(all);
        await hands.turn(practice.hint.value[0].text);
        expect(coached.idea.value!.text).toBe(text);
      }
      await hands.turn(practice.hint.value[0].text);
    }
    expect(said).toHaveLength(5);
    said.forEach((text, i) => expect(text).not.toBe(said[i - 1]));
    // Then it's theirs to do alone.
    expect([coached.last.value!.helped, practice.stays.value]).toEqual([true, true]);
  });

  it('judges a good one by its plan, and shows what came next where they had to stop', async () => {
    const { coached, practice, hands } = await crosses('cross:6');
    for (const stop of [3, 0]) {
      await hands.setUp();
      const turns = waysOn(hands);
      await hands.turn(turns.slice(0, stop).join(' '));
      if (stop) await vi.advanceTimersByTimeAsync(1_300);
      // The way they're on, and not a new one from there.
      const next = stop && planFor('cross:6', practice.start.value!, practice.start.value!, SOLVING_HOLD, {})!.walk.ideas.find((_, i, ideas) => ideas.slice(0, i + 1).flatMap(({ turns }) => turns).length > stop);
      await hands.turn(turns.slice(stop).join(' '));
      await vi.advanceTimersByTimeAsync(10);
      expect(coached.story.value).toMatchObject({ best: 6, used: 6, fine: true });
      expect(coached.last.value!.planned).toBe(stop || undefined);
      if (next) expect(coached.missed.value).toMatchObject({ text: next.text, lit: next.lit });
      else expect(coached.missed.value).toBeNull();
    }
  });

  it('goes back with any turn after one that could be better, and lets them choose again', async () => {
    const { coached, practice, hands, best, astray } = await crosses('cross:4');
    await hands.setUp();
    const start = hands.state;
    await astray();
    await astray();
    await hands.turn(best());
    // Hands that come to rest don't mean anything yet.
    await hands.turn('D');
    await settle();
    expect(practice.phase.value).toBe('done');
    await hands.turn('D');
    await vi.advanceTimersByTimeAsync(100);
    expect([practice.phase.value, coached.story.value]).toEqual(['setup', null]);
    await hands.setUp();
    expect([hands.state, practice.asks.value]).toEqual([start, true]);
    // Turning is a choice, too.
    await hands.turn('R');
    expect([practice.phase.value, practice.choice.value, practice.hint.value]).toEqual(['turning', 'alone', []]);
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

const tasks = (...list: Task[]): NextTask => () => list.shift() ?? null;
/** A case from the side it's taught from, with nothing in view. */
const alone = async (item: ItemId = 'pll:T') => {
  const it = await begin(tasks({ item, mode: 'learn' }, { item, mode: 'test', again: true }, { item, mode: 'test' }));
  await it.hands.setUp();
  await it.hands.followHints();
  await vi.advanceTimersByTimeAsync(2_500);
  await it.hands.setUp();
  return it;
};

describe('an algorithm with a coach', () => {

  it('leads through a pattern at a time, with one thought that stays as long as it takes', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'learn' }, { item: 'pll:T', mode: 'help' }));
    await hands.setUp();
    expect(coached.lit.value).toBeNull();
    const { parts, idea } = HANDLES.T;
    const said: string[][] = [];
    while (practice.hint.value.length) {
      const [{ look, text }, { patterns, step }] = [coached.idea.value!, coached.alg.value!];
      if (said.at(-1)?.[1] !== text) said.push([look!, text]);
      expect([patterns.map((turns) => turns.join(' ')), step]).toEqual([parts.map(([turns]) => turns), true]);
      expect(due(coached)).toBe(heldText(SOLVING_HOLD, practice.hint.value[0].text));
      await hands.turn(practice.hint.value[0].text);
    }
    // The name is part of the thought already.
    expect([said[0][0], said[0][1]]).toEqual(['', expect.stringContaining('exy move')]);
    expect(said.slice(1)).toEqual(parts.slice(1).map(([, thought]) => ['', thought || idea]));
    expect([practice.phase.value, coached.shown.value!.done, coached.story.value]).toEqual(['done', 14, null]);
    // What there is to remember stays while the next set-up begins, two seconds later.
    await vi.advanceTimersByTimeAsync(1_900);
    expect(practice.phase.value).toBe('done');
    await vi.advanceTimersByTimeAsync(300);
    expect([practice.phase.value, coached.summary.value?.item]).toEqual(['setup', 'pll:T']);
    await hands.turn(practice.setup.value[0].text);
    expect(coached.summary.value).toBeNull();
  });

  it('is its own set-up where twice brings the cube back, in the same patterns', async () => {
    for (const id of ['E', 'F', 'H', 'Ja', 'Jb', 'Na', 'Nb', 'Ra', 'Rb', 'T', 'Y', 'Z', 'V', 'Aa', 'Ga', 'Ua']) {
      const { coached, practice, hands } = await begin(tasks({ item: `pll:${id}`, mode: 'learn' }));
      const { value: twice } = coached.twice;
      // V turns the whole cube.
      expect(twice?.of ?? 0, id).toBe({ V: 0, Ga: 3, Aa: 3, Ua: 3 }[id] ?? 2);
      if (twice) {
        expect(due(coached, twice)).toBe(twice.patterns[0][0]);
        const [first] = practice.setup.value;
        await hands.turn(first.text);
        const half = first.text.endsWith('2') || /^[xMrl]/.test(twice.patterns[0][0]);
        if (!half) expect(coached.twice.value!.done, id).toBe(1);
      }
      await hands.setUp();
      expect(coached.twice.value).toBeNull();
      const { patterns } = coached.alg.value!;
      if (twice) expect(twice.patterns.slice(0, patterns.length), id).toEqual(patterns);
      if (twice) expect(twice.patterns.length - patterns.length, id).toBe(['Jb', 'Ra', 'Rb', 'Ga'].includes(id) ? 1 : 0);
      await hands.followHints();
      expect(['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(hands.state, top))), id).toBe(true);
    }
  });

  it('keeps its place in the set-up after a wrong turn', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'learn' }));
    await hands.turn(cube('R U F'));
    expect([coached.twice.value!.done, practice.setup.value[0]]).toMatchObject([2, { text: cube("F'"), wrong: true }]);
    await hands.turn(cube("F' R'"));
    expect(coached.twice.value!.done).toBe(3);
  });

  it('names a pattern that has a name, where the thought doesn’t', async () => {
    const { coached, hands, practice } = await begin(tasks({ item: 'pll:Jb', mode: 'learn' }));
    await hands.setUp();
    const named = new Map<string, string>();
    while (practice.hint.value.length) {
      const { patterns, done } = coached.alg.value!;
      const at = patterns.findIndex((_, i) => patterns.slice(0, i + 1).flat().length > done);
      named.set(patterns[at].join(' '), coached.idea.value!.look!);
      await hands.turn(practice.hint.value[0].text);
    }
    expect([named.get("R U R' U'"), named.get("R' F")]).toEqual(['Sexy move.', '']);
  });

  it('says what to see before the turns, and nothing once they turn', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'oll:27', mode: 'test' }));
    await hands.setUp();
    expect([coached.shown.value, coached.hint.value]).toEqual([null, null]);
    await vi.advanceTimersByTimeAsync(2_900);
    expect(coached.hint.value).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    // What to see, or how to turn the top until it lies like that.
    expect(coached.hint.value!.text).toMatch(/^One corner/);
    // Lining up the top is still looking.
    await hands.turn("D D'");
    await vi.advanceTimersByTimeAsync(10);
    expect(coached.hint.value).not.toBeNull();
    for (const { face, quarters } of [...practice.ahead]) {
      for (let i = 0; i < (quarters === 2 ? 2 : 1); i++) await hands.turn(formatTurns([{ face, quarters: quarters === 2 ? 1 : quarters }]), 900);
      if (face !== 'D') expect(coached.hint.value).toBeNull();
    }
    expect(practice.last.value).toMatchObject({ ok: true, helped: false });
  });

  it('gives whoever stops in the middle the thought, but never the turns', async () => {
    const { coached, practice, hands } = await alone();
    const { parts, idea } = HANDLES.T;
    await hands.turn(cube("R U R' U' R' F"));
    await vi.advanceTimersByTimeAsync(1_900);
    expect(coached.hint.value).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect([coached.hint.value!.text, coached.alg.value]).toEqual([parts[2][1], null]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([coached.hint.value!.text, coached.alg.value, coached.next.value.turn]).toEqual([parts[2][1], null, undefined]);
    // Then they ask for them, and they stay.
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    expect(coached.alg.value).toEqual({ patterns: parts.map(([turns]) => turns.split(' ')), done: 6, step: true });
    await hands.turn(cube("R2 U' R' U'"));
    expect([coached.alg.value!.done, coached.idea.value!.text]).toEqual([10, parts[3][1] || idea]);
    await hands.turn(cube("R U R' F'"));
    expect(practice.last.value).toMatchObject({ ok: true, helped: true });
  });

  it('says the same thought with and without the turns', async () => {
    const { coached, hands } = await begin(tasks({ item: 'pll:Jb', mode: 'learn' }, { item: 'pll:Jb', mode: 'test', again: true }));
    await hands.setUp();
    const patterns = coached.alg.value!.patterns;
    await hands.followHints();
    await vi.advanceTimersByTimeAsync(2_500);
    await hands.setUp();
    await hands.turn(cube(patterns[0].join(' ')));
    await vi.advanceTimersByTimeAsync(2_100);
    const { look, text } = coached.hint.value!;
    expect(look).toBe('Sexy move.');
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    expect([coached.alg.value!.patterns, coached.idea.value]).toMatchObject([patterns, { look, text }]);
  });

  it('takes the thought away once its pattern is done', async () => {
    const { coached, hands } = await alone();
    await hands.turn(cube("R U R' U' R' F"));
    await vi.advanceTimersByTimeAsync(2_100);
    const { text } = coached.hint.value!;
    await hands.turn(cube("R2 U' R'"));
    expect(coached.hint.value!.text).toBe(text);
    await hands.turn(cube("U'"));
    expect(coached.hint.value).toBeNull();
  });

  it('says nothing about a wrong turn before they ask', async () => {
    const { coached, practice, hands } = await alone();
    await hands.turn(cube("R U R' U' R' F'"));
    await vi.advanceTimersByTimeAsync(30_000);
    const nothing = [null, null, []];
    const inView = () => [coached.alg.value, coached.hint.value, practice.hint.value];
    expect(inView()).toEqual(nothing);
    // A hint says so, without the turn that takes it back.
    await coached.giveHint();
    expect(coached.hint.value).toMatchObject({ text: 'The last turn was wrong.', wrong: true });
    expect(practice.hint.value).toEqual([]);
    await hands.turn(cube('U'));
    expect(coached.hint.value!.text).toBe('The last 2 turns were wrong.');
    // Help shows it.
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    expect(practice.hint.value[0]).toMatchObject({ text: cube("U'"), wrong: true });
    expect(coached.alg.value).toMatchObject({ done: 5 });
    await hands.followHints();
    expect(practice.last.value).toMatchObject({ ok: true, helped: true });
  });

  it('goes back after one that went wrong, and lets them choose', async () => {
    const { coached, practice, hands } = await begin(tasks({ item: 'pll:T', mode: 'test' }, { item: 'pll:Y', mode: 'test' }));
    await hands.setUp();
    const start = hands.state;
    await hands.turn('R F L B R U');
    await vi.advanceTimersByTimeAsync(6_000);
    expect([practice.phase.value, practice.stays.value, coached.last.value?.ok]).toEqual(['done', true, false]);
    await hands.turn('D');
    await vi.advanceTimersByTimeAsync(100);
    await hands.setUp();
    expect([hands.state, practice.asks.value]).toEqual([start, true]);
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
    await vi.advanceTimersByTimeAsync(10);
    expect(coached.shown.value!.done).toBe(0);
    await hands.followHints();
    expect([practice.phase.value, practice.stays.value, coached.last.value]).toMatchObject(['done', true, { ok: true, helped: true, mode: 'learn' }]);
    coached.again('alone');
    await settle();
    await hands.setUp();
    expect([practice.stays.value, hands.state, practice.asks.value]).toEqual([false, start, false]);
  });
});

it('shows a pair the way it goes in, also after turns of their own', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  const { pieces } = coached.lit.value!;
  const start = hands.state;
  expect(pieces).toHaveLength(4);
  await hands.turn('D');
  coached.help();
  await vi.advanceTimersByTimeAsync(10);
  // Still the same pair, though it lies another way by now.
  expect(coached.idea.value!.lit.pieces).toEqual(pieces);
  await hands.followHints();
  // All of it, from where it began.
  expect(coached.summary.value).toMatchObject({ walk: { start }, lit: { pieces } });
  expect(practice.stays.value).toBe(true);
});

it('leads through a pair by what each turn is for: hide one, bring the other over, put them in', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  await practice.show(true);
  const said: { look?: string; text: string }[] = [];
  while (practice.hint.value.length) {
    said.push(coached.idea.value!);
    await hands.turn(practice.hint.value[0].text);
  }
  expect(said.at(-1)).toMatchObject({ look: 'They’re a pair: put them in.', text: expect.stringMatching(/^Close \w+: the pair drops in\.$/) });
  said.forEach(({ look, text }, i) => {
    if (!i && !look) return expect(text).toMatch(/^Turn the cube: /);
    expect(look).toMatch(/^(Free them up|Pair them up|They’re a pair: put them in|The edge is (red|green|orange|blue) on top|White’s up|They don’t match|They’re apart|(The corner’s|The edge is) stuck in a slot)\.$/);
    expect(text).not.toBe(said[i - 1]?.text);
  });
});

it('says how a pair goes on when they’re stuck, and goes on with every turn', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  await vi.advanceTimersByTimeAsync(4_900);
  expect(coached.hint.value).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(coached.hint.value!.text).not.toBe('');
  expect(practice.hint.value).toEqual([]);
  // The hinted turn brings the next hint at once.
  let isLit = true;
  const stop = coached.hint.subscribe((hint) => { isLit &&= !!hint; });
  await hands.turn(formatTurns(practice.ahead.slice(0, 1)));
  stop();
  expect([isLit, coached.hint.value!.text !== '']).toEqual([true, true]);
  const other = ['R', 'F', 'L', 'B'].find((side) => practice.ahead.every((turn) => turn.face !== side))!;
  await hands.turn(`${other} ${other}' D`);
  expect(coached.hint.value).toBeNull();
  await vi.advanceTimersByTimeAsync(2_100);
  expect(coached.hint.value).not.toBeNull();
});

/** What's said from now on. */
function hearing(cues: Cues): string[] {
  const heard: string[] = [];
  vi.spyOn(cues, 'talk').mockImplementation((words) => {
    const now = typeof words === 'string' ? words : words();
    if (now) heard.push(now);
  });
  return heard;
}

describe('hint and help', () => {
  /** All that can be seen. */
  const inView = ({ hint, alg, idea, practice }: Coached) =>
    JSON.stringify([hint.value, alg.value, idea.value, practice.choice.value, practice.hint.value.map(({ text }) => text), practice.phase.value]);

  it('are the same whether they’re tapped or said, but only who says them hears the answer', async () => {
    for (const offers of [false, true]) {
      for (const word of ['hint', 'help'] as const) {
        const seen: string[][] = [];
        for (const isSaid of [false, true]) {
          vi.spyOn(Math, 'random').mockImplementation(seeded(2));
          const { coached, hands, cues } = await begin(() => ({ item: 'pll:T', mode: 'test' }), { offers });
          const heard = hearing(cues);
          let hear: ((word: 'hint' | 'help') => void) | null = null;
          vi.spyOn(cues, 'listen').mockImplementation((heard) => { hear = heard; });
          await hands.setUp();
          if (isSaid) hear!(word);
          else if (word === 'hint') void coached.giveHint();
          else coached.help();
          await vi.advanceTimersByTimeAsync(20);
          const all = coached.alg.value?.patterns;
          const views = [inView(coached)];
          for (const turn of coached.practice.ahead.slice(0, 5)) {
            await hands.turn(formatTurns([turn]));
            // A hint is only the thought, and it goes on. The turns of help are all there, and stay.
            expect([!!coached.hint.value, coached.alg.value?.patterns]).toEqual([word === 'hint', all]);
            views.push(inView(coached));
          }
          expect(all !== undefined).toBe(word === 'help');
          seen.push(views);
          expect(heard.length > 0, `${word} ${isSaid ? 'said' : 'tapped'}`).toBe(isSaid);
          // Help is what the pattern is about in a few words, and then its turns. It waits for that one.
          if (isSaid) expect(heard[0]).toMatch(word === 'help' ? /^([^.]*\. )?((U( two| prime)?|sexy move)(, )?)+\.$/ : /[a-z]{4}/);
        }
        expect(seen[0]).toEqual(seen[1]);
      }
    }
  });

  it('says more the second time, and then there’s nothing left to say', async () => {
    const { coached, hands } = await alone('pll:T');
    await coached.giveHint();
    expect([coached.hint.value!.text, coached.canHint.value]).toEqual([expect.stringContaining(caseOf(caseIn('pll:T')).look), true]);
    await coached.giveHint();
    expect([coached.hint.value!.text, coached.canHint.value, coached.alg.value]).toEqual([expect.stringContaining(HANDLES.T.parts[0][1]), false, null]);
    await hands.turn('D');
  });

  it('tell what every turn of a cross does, aloud as well, and can be put away', async () => {
    const { coached, practice, hands, cues } = await crosses('cross:5');
    const talk = vi.spyOn(cues, 'talk');
    await hands.setUp();
    coached.help(true);
    await vi.advanceTimersByTimeAsync(10);
    expect([coached.byIdea.value, coached.alg.value!.step]).toEqual([true, false]);
    for (let i = 0; i < 3; i++) {
      const words = talk.mock.calls.at(-1)![0];
      expect(typeof words === 'string' ? words : words()).toBe(spokenText(coached.idea.value!.text));
      await hands.turn(practice.hint.value[0].text);
    }
    talk.mockClear();
    coached.hide();
    expect([coached.alg.value, coached.idea.value, coached.wants.value]).toEqual([null, null, 'nothing']);
    await hands.turn('D');
    expect(talk.mock.calls.filter(([words]) => words)).toEqual([]);
    // They can ask again.
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    expect(coached.alg.value).not.toBeNull();
  });

  it('go together: the turns stay when they ask for a hint, too', async () => {
    const { coached, hands } = await begin(() => ({ item: 'pll:T', mode: 'test' }));
    await hands.setUp();
    await coached.giveHint();
    expect(coached.alg.value).toBeNull();
    coached.help();
    await vi.advanceTimersByTimeAsync(10);
    const { patterns } = coached.alg.value!;
    expect(coached.alg.value).toEqual({ patterns, done: 0, step: true });
    await coached.giveHint();
    expect(coached.alg.value).toEqual({ patterns, done: 0, step: true });
    coached.stopHelp();
    await coached.giveHint();
    expect(coached.alg.value).toEqual({ patterns, done: 0, step: false });
    // Also after a wrong turn.
    await hands.turn('F');
    expect([coached.alg.value, coached.practice.hint.value[0].wrong]).toEqual([{ patterns, done: 0, step: false }, true]);
  });

  it('says and shows it when the whole cube has to be turned', async () => {
    const { coached, hands, cues } = await begin(() => ({ item: 'pll:Ja', mode: 'test', start: applyTurns(SOLVED, formatTurns(algTurns("x R2 F R F' R U2 r' U r U2 x'", SOLVING_HOLD))) }));
    const heard = hearing(cues);
    await hands.setUp();
    coached.help(true);
    await vi.advanceTimersByTimeAsync(20);
    expect([due(coached), heard.at(-1)]).toEqual(['x', expect.stringMatching(/^[^.]+\. roll it away, R two/)]);
    await hands.turn(formatTurns(coached.practice.ahead.slice(0, 1)));
    expect(due(coached)).toBe('F');
  });

  it('says a wrong turn, and a pattern again after a while, but not for ever', async () => {
    const { coached, practice, hands, cues } = await begin(() => ({ item: 'pll:T', mode: 'test' }));
    const heard = hearing(cues);
    await hands.setUp();
    coached.help(true);
    await vi.advanceTimersByTimeAsync(20);
    expect(heard).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    // What it's about isn't said again.
    expect(heard).toEqual([heard[0], ...Array(2).fill(heard[0].split('. ').at(-1))]);
    const wrong = practice.hint.value[0].text[0] === 'R' ? 'F' : 'R';
    await hands.turn(wrong);
    await vi.advanceTimersByTimeAsync(600);
    expect(heard.at(-1)).toBe(`Back. ${spokenTurn(heldText(SOLVING_HOLD, `${wrong}'`) as never)}.`);
  });
});

it('leads back from an open side, instead of giving up on the pair', async () => {
  const { coached, practice, hands } = await begin(() => ({ item: 'f2l:top-front/right-r', mode: 'test' }));
  await hands.setUp();
  const start = hands.state;
  const turns = ['R', 'F', 'L', 'B'].filter((turn) => practice.ahead.every(({ face }) => face !== turn));
  await hands.turn(turns[0]);
  coached.help();
  await vi.advanceTimersByTimeAsync(10);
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
  expect([coached.canAsk.value, practice.hint.value]).toEqual([false, []]);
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
