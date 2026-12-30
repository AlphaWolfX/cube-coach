import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers } from '../src/app/answers';
import type { AskCoach } from '../src/app/answers';
import { itemOf, open } from '../src/app/coaches';
import { bitesOf, hintIn, spokenText, spokenTurn, spokenTurns } from '../src/app/bites';
import { Stuck } from '../src/app/stuck';
import { type Walk, handLesson, nextUp, turnsIn } from '../src/app/walks';
import { CUE_SETTINGS, type Word } from '../src/cues';
import { type Hold, SOLVING_HOLD, algTurns, rotateHold } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns, isSolved, parseTurn, parseTurns } from '../src/cube/state';
import { crossDone, practiceAll } from '../src/f2l';
import { type CaseId, CASES, HANDLES, caseOf, f2lSolved, oriented, readChunks, readyState } from '../src/lastlayer';
import type { CaseRecord, ItemId, Standing } from '../src/training';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const ask = (async (name: keyof typeof answers, ...args: never[]) => (answers[name] as (...args: never[]) => unknown)(...args)) as AskCoach;

interface Someone { stands?: Record<string, Standing>; voice?: boolean; hold?: Hold }

/** Someone with a cube, and the app beside it. */
function someone({ stands = {}, voice = true, hold = SOLVING_HOLD }: Someone = {}) {
  const said: string[] = [];
  let heard: ((word: Word) => void) | null = null;
  const records = new Map(CASES.map(({ step, id: one }) => itemOf(step, one)).map((item) => [item, { item, standing: stands[item] ?? 'never', clean: 0 } as CaseRecord]));
  const held = signal<Hold | null>(hold);
  const stuck = new Stuck({
    ask,
    cues: {
      settings: { ...CUE_SETTINGS, voice, listen: true },
      talk: (words, over) => { if (words && voice) said.push(words); over?.(); },
      listen: (listener) => { heard = voice ? listener : null; },
    },
    link: { hold: held, asked: signal(SOLVING_HOLD) },
    training: () => ({ records: signal<ReadonlyMap<ItemId, CaseRecord>>(records), taught: signal({}) }),
  });
  const cube = { state: SOLVED };
  const turn = (turns: string) => {
    for (const one of parseTurns(turns)) for (let i = 0; i < (one.quarters === 2 ? 2 : 1); i++) {
      const quarter = one.quarters === 2 ? { ...one, quarters: 1 as const } : one;
      cube.state = applyTurn(cube.state, quarter);
      stuck.turn(quarter, cube.state);
    }
  };
  /** Turns whatever it shows until there's nothing more. */
  const obey = () => { for (let i = 0; stuck.next.peek() && i < 60; i++) turn(formatTurn(parseTurn(stuck.next.peek()!.text))); };
  return { stuck, said, cube, held, turn, obey, say: (word: Word) => heard?.(word), hears: () => heard !== null, wait: (ms: number) => vi.advanceTimersByTimeAsync(ms) };
}

/** Someone in the last layer of a solve, with one case on top after the first turn. `after`: what's left to do after its algorithm. */
function inTheEnd(id: CaseId, options?: Someone, after = '') {
  const one = someone(options);
  // The last pair goes in with this.
  const last = "R U R'";
  const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf(id).algs[0].text, SOLVING_HOLD)) + after));
  one.cube.state = applyTurns(start, invertTurns(last));
  one.turn(last);
  return one;
}

/** What was read out, turn by turn. */
const readOut = (said: readonly string[]) => said.join(' ').replace(/sexy move/gi, "R, U, R prime, U prime").replaceAll('.', ',').split(', ').map((one) => one.replace(',', '')).filter(Boolean);
/** The way it teaches a case, from where that begins. */
const lesson = (id: CaseId): Walk => handLesson(itemOf(caseOf(id).step, id), { alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from: readyState(caseOf(id)) }, {});

describe('being stuck on a PLL', () => {
  it('says its name once, and nothing before that', async () => {
    const { stuck, said, wait, hears } = inTheEnd('Jb');
    await wait(3_900);
    expect([stuck.name.value, said, hears(), stuck.spoke.value]).toEqual(['', [], false, false]);
    await wait(200);
    expect(stuck.spoke.value).toBe(true);
    expect([stuck.name.value, said, hears()]).toEqual(['Jb perm', ['J B perm.'], true]);
    await wait(30_000);
    expect(said).toHaveLength(1);
    // The way is on screen for whoever looks, but only read out to whoever asks.
    expect(stuck.shown.value).toMatchObject({ done: 0 });
    expect([stuck.helping.value, stuck.helpedWith]).toEqual([false, ['pll']]);
  });

  it('gives one idea when they say hint, and still listens for help', async () => {
    const { stuck, said, say, wait, hears } = inTheEnd('Jb');
    await wait(4_100);
    say('hint');
    await wait(10);
    expect(stuck.hint.value).not.toBe('');
    expect(said).toEqual(['J B perm.', spokenText(stuck.hint.value)]);
    expect([stuck.name.value, stuck.helping.value, hears()]).toEqual(['Jb perm', false, true]);
    say('help');
    expect(said).toHaveLength(3);
  });

  it('waits longer with what they do well, and keeps quiet with the voice off', async () => {
    const known = inTheEnd('Jb', { stands: { 'pll:Jb': 'good' } });
    await known.wait(6_900);
    expect(known.said).toEqual([]);
    await known.wait(200);
    expect(known.said).toEqual(['J B perm.']);
    const { stuck, said, wait } = inTheEnd('Jb', { voice: false });
    await wait(4_100);
    // It's all there to see.
    stuck.help(true);
    expect([stuck.name.value, stuck.alg.value?.done, said]).toEqual(['Jb perm', 0, []]);
  });

  it('answers a tap without a sound', async () => {
    const { stuck, said, wait, obey, cube, hears } = inTheEnd('T');
    await wait(4_100);
    const { length } = said;
    await stuck.giveHint();
    expect(stuck.hint.value).toBe('A sexy move at both ends. The last one closes the front.');
    // Once more says it once more.
    await stuck.giveHint();
    expect(stuck.hint.value).toBe('A sexy move at both ends. The last one closes the front.');
    // The turns stay where they are.
    expect(stuck.alg.value).toEqual({ patterns: HANDLES.T.parts.map(([turns]) => turns.split(' ')), done: 0 });
    expect([stuck.next.value !== undefined, stuck.lit.value !== null]).toEqual([true, true]);
    stuck.help();
    expect(stuck.alg.value!.done).toBe(0);
    // They may still say it instead.
    expect(hears()).toBe(true);
    obey();
    await wait(60_000);
    expect([isSolved(cube.state), said.length]).toEqual([true, length]);

    const other = inTheEnd('T');
    await other.wait(4_100);
    other.stuck.help();
    other.say('help');
    expect(other.said.at(-1)).toBe('sexy move.');
  });

  it('goes on to the next idea with the next pattern', async () => {
    const { stuck, wait, turn } = inTheEnd('H');
    await wait(4_100);
    await stuck.giveHint();
    turn('R');
    expect([stuck.hint.value, stuck.lit.value]).toEqual(['Middle twice, every time. The top goes once, twice, once.', null]);
    turn(formatTurns(algTurns('M2 U', SOLVING_HOLD)).replace('R2', 'R'));
    expect(stuck.hint.value).toBe('Twice.');
    expect(stuck.alg.value).toEqual({ patterns: [['M2', 'U'], ['M2', 'U2'], ['M2', 'U'], ['M2']], done: 2 });
  });

  it('goes on to the last turn of the top', async () => {
    const { stuck, said, cube, wait, obey, turn } = inTheEnd('T', undefined, " D'");
    await wait(4_100);
    stuck.help(true);
    turn(formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)));
    expect([isSolved(cube.state), stuck.name.value, said.at(-1)]).toEqual([false, 'T perm', 'U prime.']);
    obey();
    expect([isSolved(cube.state), stuck.name.value, stuck.alg.value]).toEqual([true, '', null]);
  });

  it('walks through it when they say help, a few turns at a time', async () => {
    const { stuck, said, say, wait, obey, cube, hears } = inTheEnd('T');
    await wait(4_100);
    say('help');
    expect(stuck.helpedWith).toEqual(['pll']);
    expect(hears()).toBe(false);
    expect(stuck.shown.value!.done).toBe(0);
    expect(said.at(-1)).toBe('sexy move.');
    obey();
    expect(isSolved(cube.state)).toBe(true);
    expect([stuck.name.value, stuck.shown.value, stuck.next.value]).toEqual(['', null, undefined]);
    // Every turn once, in order.
    expect(readOut(said.slice(1))).toEqual(turnsIn(lesson('T')).map(({ text }) => spokenTurn(text)));
    // And nothing after it.
    const { length } = said;
    await wait(60_000);
    expect(said).toHaveLength(length);
  });

  it('works for every PLL, from every side and after any turn of the top', async () => {
    for (const { step, id } of CASES) for (const quarters of [0, 1, 2, 3] as const) {
      if (step !== 'pll') continue;
      const hold = quarters ? rotateHold(SOLVING_HOLD, 'y', quarters) : SOLVING_HOLD;
      const { stuck, turn, wait, obey, cube } = inTheEnd(id, { hold });
      if (quarters) turn(`D${['', '', '2', "'"][quarters]}`);
      await wait(4_100);
      stuck.help(true);
      expect(stuck.shown.value!.walk.hold, id).toEqual(hold);
      obey();
      expect(['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(cube.state, top))), `${id} ${quarters}`).toBe(true);
    }
  });

  it('says how to go back after a wrong turn, and then goes on', async () => {
    const { stuck, said, turn, wait, obey, cube } = inTheEnd('T');
    await wait(4_100);
    stuck.help(true);
    turn(stuck.next.value!.text);
    turn('F');
    expect(stuck.next.value).toMatchObject({ text: "F'", wrong: true });
    await wait(510);
    expect(said.at(-1)).toMatch(/^Back\. . prime\.$/);
    turn("F'");
    expect(said.at(-1)).toBe('U, R prime, U prime.');
    obey();
    expect(isSolved(cube.state)).toBe(true);
  });

  it('keeps the turns in view until they are done, whatever is turned', async () => {
    for (const ask of ['nothing', 'hint', 'help'] as const) {
      const { stuck, turn, wait, obey, cube, said } = inTheEnd('T');
      await wait(4_100);
      const { length } = said;
      if (ask === 'hint') await stuck.giveHint();
      if (ask === 'help') stuck.help();
      turn(stuck.next.value!.text);
      for (const wrong of ["F'", 'L', 'B']) {
        turn(wrong);
        expect(stuck.alg.value, `${ask} ${wrong}`).toMatchObject({ done: 1 });
        expect(stuck.next.value, `${ask} ${wrong}`).toMatchObject({ wrong: true });
      }
      obey();
      expect([isSolved(cube.state), stuck.alg.value, said.length], ask).toEqual([true, null, length]);
    }
  });

  it('finds a new way from here when taking everything back would be longer', async () => {
    const { stuck, turn, wait, obey, cube } = inTheEnd('T');
    await wait(4_100);
    stuck.help();
    turn("F' L B R' F' L B L' F");
    await wait(10);
    expect(stuck.name.value).not.toMatch(/^(T perm)?$/);
    expect(stuck.next.value).toMatchObject({ wrong: false });
    const { name } = stuck;
    for (let i = 0; name.value && i < 9; i++) { obey(); await wait(20); }
    expect(crossDone(cube.state)).toBe(true);
  });

  it('says it again when nothing is turned, but not for ever', async () => {
    const { stuck, said, wait } = inTheEnd('T');
    await wait(4_100);
    stuck.help(true);
    const count = said.length;
    await wait(7_100);
    expect(said.slice(count)).toEqual([said[count - 1]]);
    await wait(120_000);
    expect(said.slice(count)).toEqual([said[count - 1], said[count - 1]]);
  });

  it('reads long ones in patterns: M two, U', async () => {
    const { stuck, said, wait, obey } = inTheEnd('H');
    await wait(4_100);
    stuck.help(true);
    obey();
    expect(said.slice(1)).toEqual(['M two, U.', 'M two, U two.', 'M two, U.', 'M two.']);
  });

  it('writes it for how they hold it by then', async () => {
    const { stuck, wait, held, obey, cube } = inTheEnd('Ra');
    await wait(4_100);
    held.value = rotateHold(SOLVING_HOLD, 'y', 1);
    expect(stuck.shown.value!.walk.hold).toEqual(held.value);
    expect(stuck.name.value).toBe('Ra perm');
    stuck.help(true);
    obey();
    expect(f2lSolved(cube.state) && oriented(cube.state)).toBe(true);
  });

  it('helps in the middle of the algorithm too, but not once they do something else', async () => {
    const { stuck, wait, turn, obey, cube } = inTheEnd('T');
    const own = formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)).split(' ');
    turn(own.slice(0, 6).join(' '));
    await wait(3_100);
    expect(stuck.name.value).toBe('T perm');
    stuck.help(true);
    expect(stuck.shown.value!.done).toBe(6);
    obey();
    expect(isSolved(cube.state)).toBe(true);

    const other = inTheEnd('Ga');
    await other.wait(4_100);
    expect(other.stuck.name.value).toBe('Ga perm');
    // T, as the first of two looks. What was offered stays in view meanwhile, without a word about it.
    other.turn(own.slice(0, 7).join(' '));
    expect([other.stuck.name.value, other.stuck.alg.value?.done, other.stuck.next.value]).toEqual(['Ga perm', 0, undefined]);
    other.turn(own.slice(7).join(' '));
    expect(other.stuck.name.value).toBe('');
  });
});

it('takes back the side that was turned, even if the one opposite is due', async () => {
  const { stuck, said, turn, wait } = inTheEnd('T');
  await wait(4_100);
  stuck.help(true);
  const { face } = parseTurn(stuck.next.value!.text);
  const opposite = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }[face];
  turn(opposite);
  expect(stuck.next.value).toMatchObject({ text: `${opposite}'`, wrong: true });
  await wait(510);
  expect(said.at(-1)).toMatch(/^Back/);
});

describe('being stuck on an OLL', () => {
  it('names the edges for whoever does it in two looks, and then the corners', async () => {
    const { stuck, wait, obey, cube, said } = inTheEnd('OLL 37', { stands: { 'oll:27': 'good' } });
    await wait(4_100);
    expect(['Line', 'L shape', 'Dot']).toContain(stuck.name.value);
    stuck.help(true);
    const [first] = said.slice(1);
    expect(first).toBeTruthy();
    while (stuck.shown.value) obey();
    expect(f2lSolved(cube.state)).toBe(true);
    expect(stuck.helpedWith).toEqual(['oll']);
    await wait(4_100);
    if (!oriented(cube.state) && stuck.name.value) {
      stuck.help(true);
      obey();
    }
    expect(f2lSolved(cube.state)).toBe(true);
  });

  it('names the case for whoever is learning it in one', async () => {
    const { stuck, wait, obey, cube, said } = inTheEnd('OLL 37', { stands: { 'oll:37': 'learning' } });
    await wait(4_100);
    // By what it looks like: nobody sees a number on the cube.
    expect([stuck.name.value, said]).toEqual(['Fish', ['Fish.']]);
    expect(stuck.lit.value).toMatchObject({ colour: 'D' });
    stuck.help(true);
    obey();
    expect(oriented(cube.state) && f2lSolved(cube.state)).toBe(true);
  });

  it('never says a number, and leaves only what tells the case in color until the next turn', async () => {
    for (const { id, step } of CASES) {
      const { stuck, wait, said, turn } = inTheEnd(id, { stands: { [itemOf(step, id)]: 'learning' } });
      await wait(4_100);
      expect(said, id).toHaveLength(1);
      expect(`${stuck.name.value} ${said[0]}`, id).not.toMatch(/O ?L ?L|\d/);
      expect(stuck.lit.value, id).not.toBeNull();
      expect(stuck.alg.value, id).toMatchObject({ done: 0 });
      turn(stuck.next.value!.text);
      expect(stuck.lit.value, id).toBeNull();
    }
    const { stuck, wait } = inTheEnd('OLL 37', { stands: { 'oll:27': 'good' } });
    await wait(4_100);
    expect(stuck.lit.value!.pieces).toEqual(['D', 'DF', 'DR', 'DB', 'DL']);
  });
});

it('forgets everything once the solve is over', async () => {
  const { stuck, wait } = inTheEnd('Jb');
  await wait(4_100);
  stuck.help(true);
  stuck.over();
  expect([stuck.name.value, stuck.shown.value, stuck.next.value, stuck.helpedWith]).toEqual(['', null, undefined, []]);
});

it('says turns as a person would', () => {
  expect(["R", "R'", 'R2', "R2'", 'r', "Rw'", 'M2', 'x', "y'"].map(spokenTurn))
    .toEqual(['R', 'R prime', 'R two', 'R two', 'wide R', 'wide R prime', 'M two', 'roll it away', 'left side to the front']);
});

it('never says more at once than fits in a head', () => {
  for (const { id } of CASES) {
    const walk = lesson(id);
    const bites = bitesOf(walk);
    bites.forEach(({ from, to }) => expect(spokenTurns(turnsIn(walk).slice(from, to).map(({ text }) => text)).split(', ').length, id).toBeLessThanOrEqual(5));
    expect([bites[0].from, bites.at(-1)!.to]).toEqual([0, turnsIn(walk).length]);
    bites.slice(1).forEach(({ from }, i) => expect(from).toBe(bites[i].to));
    expect(hintIn(walk, 0).text, id).not.toBe('');
  }
});

it('has something to remember for the first algorithm of every case', () => {
  for (const { id, algs: [{ text }], step } of CASES) {
    const { top, idea, parts } = HANDLES[id];
    expect(readChunks(parts.map(([turns]) => turns).join(' ')).text, id).toBe(text);
    expect(idea.split(' ').length, id).toBeLessThanOrEqual(14);
    const { ideas } = handLesson(itemOf(step, id), { alg: 0, top: 1, front: SOLVING_HOLD.front, done: 0, from: applyTurns(readyState(caseOf(id)), "D'") }, {});
    expect(ideas[0].text, id).toBe([top, idea].filter(Boolean).join(' '));
    expect(ideas.map(({ turns }) => turns.map((turn) => turn.text).join(' ')), id).toEqual(['U', ...parts.map(([turns]) => turns)]);
  }
});

it('says a sentence with turns in it as a person would', () => {
  expect(spokenText("Green-red is next: (R U R') sexy move, R2 and a small L.")).toBe('Green red is next: R U R prime sexy move, R two and a small L.');
});

/** Scrambles from a list of numbers that's always the same. */
function scrambled(seed: number): string {
  const random = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
  return applyTurns(SOLVED, Array.from({ length: 20 }, () => `URFDLB`[Math.floor(random() * 6)] + ['', "'", '2'][Math.floor(random() * 3)]).join(' '));
}

describe('being stuck before the last layer', () => {
  it('leads through a whole solve, step by step, if they say help every time', async () => {
    for (const seed of [3, 17, 2_024]) {
      const { stuck, said, cube, obey, say, hears, wait } = someone();
      cube.state = scrambled(seed);
      stuck.ready(cube.state);
      // They may ask right away.
      expect(hears()).toBe(true);
      const names: string[] = [];
      const isOver = () => isSolved(cube.state);
      for (let steps = 0; !isOver() && steps < 12; steps++) {
        for (let i = 0; !stuck.name.value && i < 30; i++) await wait(1_000);
        names.push(stuck.name.value);
        const before = said.length;
        say('help');
        await wait(10);
        expect(stuck.helping.value).toBe(true);
        const { walk } = stuck.shown.value!;
        obey();
        expect(readOut(said.slice(before)).length, stuck.name.value).toBeGreaterThanOrEqual(turnsIn(walk).filter(({ turns }) => turns.length).length);
        // It stops there, and explains nothing.
        expect([stuck.name.value, stuck.helping.value]).toEqual(['', false]);
      }
      expect(isOver()).toBe(true);
      expect(names[0]).toMatch(/^White-(red|green|blue|orange)$/);
      expect(names.slice(1, 3).every((name) => / pair$/.test(name))).toBe(true);
      expect(stuck.helpedWith.slice(0, 2)).toEqual(['cross', 'f2l']);
    }
  });

  it('waits longer for someone who’s only looking, and says what to look for', async () => {
    const { stuck, said, cube, turn, wait, obey } = someone();
    const { state } = practiceAll(SOLVED, SOLVING_HOLD, true, () => 0.4);
    cube.state = applyTurns(state, "D'");
    stuck.startFrom(cube.state);
    turn('D');
    await wait(5_900);
    expect(said).toEqual([]);
    await wait(200);
    expect(said).toEqual([`${nextUp(cube.state, SOLVING_HOLD, true)!.name.replace('-', ' ')}.`]);
    expect(stuck.helpedWith).toEqual([]);
    // Turning the top meanwhile is fine: what's in view is the way from here.
    for (const top of ['D', 'D', 'D']) {
      turn(top);
      expect(stuck.alg.value).not.toBeNull();
      await wait(10);
      expect(stuck.next.value).toMatchObject({ wrong: false });
    }
    const { length } = open(cube.state);
    obey();
    expect([crossDone(cube.state), open(cube.state).length]).toEqual([true, length - 1]);
    expect(said).toHaveLength(1);
  });

  it('gives short ideas that are true for where they are', async () => {
    for (let seed = 1; seed < 40; seed++) {
      const start = scrambled(seed);
      const cross = nextUp(start, SOLVING_HOLD, false)!;
      const pair = nextUp(practiceAll(SOLVED, SOLVING_HOLD, true, () => (seed % 10) / 10).state, SOLVING_HOLD, true)!;
      for (const { walk } of [cross, pair]) turnsIn(walk).forEach((_, done) => {
        const hint = hintIn(walk, done).text;
        expect(hint).not.toBe('');
        expect(spokenText(hint)).not.toMatch(/['’]\s|\(|\d/);
      });
    }
  });

  it('goes on from wherever they are: with a side open, and after turns of their own', async () => {
    const { stuck, cube, turn, wait, obey, said } = someone();
    const { state } = practiceAll(SOLVED, SOLVING_HOLD, true, () => 0.7);
    cube.state = state;
    stuck.startFrom(state);
    turn('R');
    expect(crossDone(cube.state)).toBe(false);
    await wait(6_100);
    expect(stuck.name.value).toMatch(/ pair$/);
    stuck.help(true);
    turn(stuck.next.value!.text);
    // Not what it said, and more than a slip.
    turn('D B D B');
    await wait(10);
    expect(stuck.next.value).toMatchObject({ wrong: false });
    expect(said.at(-1)).not.toMatch(/^Back/);
    obey();
    expect(crossDone(cube.state)).toBe(true);
  });

  it('says nothing with the voice off', async () => {
    const { stuck, said, cube, wait, hears } = someone({ voice: false });
    cube.state = scrambled(5);
    stuck.ready(cube.state);
    await wait(60_000);
    expect([stuck.name.value, said, hears()]).toEqual([expect.stringMatching(/^White-/), [], false]);
  });
});
