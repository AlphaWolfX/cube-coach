import { type Signal, signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers } from '../src/app/answers';
import type { AskCoach } from '../src/app/answers';
import { itemOf, open } from '../src/app/coaches';
import { bitesOf, hintIn, spokenText, spokenTurn, spokenTurns } from '../src/app/bites';
import type { Helper } from '../src/app/settings';
import { Stuck } from '../src/app/stuck';
import { type Walk, handLesson, nextUp, turnsIn } from '../src/app/walks';
import type { Word } from '../src/cues';
import { type Hold, SOLVING_HOLD, algTurns, rotateHold } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns, isSolved, parseTurn, parseTurns, placeAfter, placeOf } from '../src/cube/state';
import { crossDone, pairName, practiceAll, waysToSolve } from '../src/f2l';
import { type CaseId, CASES, HANDLES, caseOf, f2lSolved, oriented, readChunks, readyState } from '../src/lastlayer';
import type { CaseRecord, ItemId, Standing } from '../src/training';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const ask = (async (name: keyof typeof answers, ...args: never[]) => (answers[name] as (...args: never[]) => unknown)(...args)) as AskCoach;

interface Someone { stands?: Record<string, Standing>; voice?: boolean; hold?: Hold; helper?: Helper | Signal<Helper> }

/** Someone with a cube, and the app beside it. */
function someone({ stands = {}, voice = true, hold = SOLVING_HOLD, helper = { on: false, when: 'next' } }: Someone = {}) {
  const said: string[] = [];
  let heard: ((word: Word) => void) | null = null;
  const records = new Map(CASES.map(({ step, id: one }) => itemOf(step, one)).map((item) => [item, { item, standing: stands[item] ?? 'never', clean: 0 } as CaseRecord]));
  const held = signal<Hold | null>(hold);
  const stuck = new Stuck({
    ask,
    cues: {
      talk: (words, over) => {
        const now = typeof words === 'string' ? words : words();
        if (now && voice) said.push(now);
        over?.();
      },
      finish: () => {},
      isTalking: false,
      listen: (listener) => { heard = voice ? listener : null; },
    },
    link: { hold: held, asked: signal(SOLVING_HOLD) },
    helper: 'peek' in helper ? helper : signal<Helper>(helper),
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
  // They're learning it, unless something else is said. A PLL that never went right is done in two looks.
  const one = someone({ ...options, ...(caseOf(id).step === 'pll' && { stands: { [itemOf('pll', id)]: 'learning', ...options?.stands } }) });
  // The last pair goes in with this.
  const last = "R U R'";
  const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf(id).algs[0].text, SOLVING_HOLD)) + after));
  one.cube.state = applyTurns(start, invertTurns(last));
  one.stuck.ready(one.cube.state);
  one.turn(last);
  return one;
}

/** What was read out, turn by turn. */
const readOut = (said: readonly string[]) => said.join(' ').replace(/sexy move/gi, "R, U, R prime, U prime").replaceAll('.', ',').split(', ').map((one) => one.replace(',', '')).filter(Boolean);
/** Only the turns: the name and what a pattern is about come before those. */
const afterName = (said: readonly string[]) => said.map((line) => line.split(/\. /).at(-1)!);
/** The way it teaches a case, from where that begins. */
const lesson = (id: CaseId): Walk => handLesson(itemOf(caseOf(id).step, id), { alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from: readyState(caseOf(id)) }, {});

describe('being stuck on a PLL', () => {
  it('says and shows nothing until they ask, however long it takes', async () => {
    const { stuck, said, say, wait, turn, hears } = inTheEnd('Jb');
    await wait(600_000);
    turn('D');
    await wait(600_000);
    expect([stuck.name.value, stuck.hint.value, stuck.alg.value, stuck.shown.value, stuck.next.value, stuck.lit.value, said]).toEqual(['', '', null, null, undefined, null, []]);
    expect([stuck.asked.value, stuck.helpedWith, hears()]).toEqual([false, [], true]);
    say('help');
    expect([stuck.name.value, stuck.asked.value, stuck.helpedWith]).toEqual(['Jb perm', true, ['pll']]);
    expect(said).toEqual([expect.stringMatching(/^J B perm\. ./)]);
  });

  it('gives the idea and no turns when they say hint, and still listens for help', async () => {
    const { stuck, said, say, wait, hears } = inTheEnd('Jb');
    say('hint');
    await wait(10);
    expect(stuck.hint.value).not.toBe('');
    expect(said).toEqual([`J B perm. ${spokenText(stuck.hint.value)}`]);
    expect([stuck.name.value, stuck.alg.value, stuck.next.value, stuck.helping.value, stuck.helpedWith, hears()]).toEqual(['Jb perm', null, undefined, false, [], true]);
    say('help');
    expect(said).toHaveLength(2);
    // Its name was said already.
    expect(said[1]).not.toMatch(/perm/);
    expect(stuck.alg.value).toMatchObject({ done: 0 });
  });

  it('shows the same with the voice off', async () => {
    const { stuck, said, hears } = inTheEnd('Jb', { voice: false });
    expect(hears()).toBe(false);
    stuck.help(true);
    expect([stuck.name.value, stuck.alg.value?.done, said]).toEqual(['Jb perm', 0, []]);
  });

  it('answers a tap without a sound', async () => {
    const { stuck, said, wait, obey, cube, hears } = inTheEnd('T');
    const idea = "Starts with a sexy move. Ends with one too, but F' closes it.";
    await stuck.giveHint();
    expect([stuck.hint.value, stuck.alg.value, stuck.lit.value !== null]).toEqual([idea, null, true]);
    await stuck.giveHint();
    expect(stuck.hint.value).toBe(idea);
    stuck.help();
    // The idea stays, and the turns come with it.
    expect([stuck.hint.value, stuck.next.value !== undefined]).toEqual([idea, true]);
    expect(stuck.alg.value).toEqual({ patterns: HANDLES.T.parts.map(([turns]) => turns.split(' ')), done: 0 });
    // They may still say it instead.
    expect(hears()).toBe(true);
    obey();
    await wait(60_000);
    expect([isSolved(cube.state), said]).toEqual([true, []]);

    const other = inTheEnd('T');
    other.stuck.help();
    other.say('help');
    expect(other.said).toEqual(['T perm. sexy move.']);
  });

  it('goes on to the next idea with the next pattern', async () => {
    const { stuck, turn } = inTheEnd('H');
    await stuck.giveHint();
    turn('R');
    expect([stuck.hint.value, stuck.lit.value]).toEqual(['Middle twice, every time. The top goes once, twice, once.', null]);
    turn(formatTurns(algTurns('M2 U', SOLVING_HOLD)).replace('R2', 'R'));
    expect([stuck.hint.value, stuck.alg.value]).toEqual(['Twice.', null]);
    stuck.help();
    expect(stuck.alg.value).toEqual({ patterns: [['M2', 'U'], ['M2', 'U2'], ['M2', 'U'], ['M2']], done: 2 });
  });

  it('goes on to the last turn of the top', async () => {
    const { stuck, said, cube, wait, obey, turn } = inTheEnd('T', undefined, " D'");
    stuck.help(true);
    turn(formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)));
    expect([isSolved(cube.state), stuck.name.value, said.at(-1)]).toEqual([false, 'T perm', 'Only the top is left. U prime.']);
    obey();
    expect([isSolved(cube.state), stuck.name.value, stuck.alg.value]).toEqual([true, '', null]);
  });

  it('walks through it when they say help, a few turns at a time', async () => {
    const { stuck, said, say, wait, obey, cube, hears } = inTheEnd('T');
    say('help');
    expect(stuck.helpedWith).toEqual(['pll']);
    expect(stuck.shown.value!.done).toBe(0);
    expect(said).toEqual(['T perm. sexy move.']);
    obey();
    expect(isSolved(cube.state)).toBe(true);
    expect([stuck.name.value, stuck.shown.value, stuck.next.value]).toEqual(['', null, undefined]);
    // Every turn once, in order.
    expect(readOut(afterName(said))).toEqual(turnsIn(lesson('T')).map(({ text }) => spokenTurn(text)));
    // And nothing after it, but it still listens.
    expect(hears()).toBe(true);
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
      stuck.help(true);
      expect(stuck.shown.value!.walk.hold, id).toEqual(hold);
      obey();
      expect(['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(cube.state, top))), `${id} ${quarters}`).toBe(true);
    }
  });

  it('says how to go back after a wrong turn, and then goes on', async () => {
    const { stuck, said, turn, wait, obey, cube } = inTheEnd('T');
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
    for (const ask of ['help', 'hint too', 'all at once'] as const) {
      const { stuck, turn, obey, cube, said } = inTheEnd('T');
      const { length } = said;
      stuck.help();
      if (ask === 'hint too') await stuck.giveHint();
      if (ask === 'all at once') stuck.stopHelp();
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
    stuck.help(true);
    const count = said.length;
    await wait(7_100);
    expect(said.slice(count)).toEqual(['sexy move.']);
    await wait(120_000);
    expect(said.slice(count)).toEqual(['sexy move.', 'sexy move.']);
  });

  it('reads long ones in patterns: M two, U', async () => {
    const { stuck, said, wait, obey } = inTheEnd('H');
    stuck.help(true);
    obey();
    // What each is about comes first, in a few words.
    expect(said).toEqual(['H perm. Middle twice, every time. M two, U.', 'Twice. M two, U two.', 'Once. M two, U.', 'Ends as it began. M two.']);
  });

  it('shows where the pieces of a PLL go until the first turn, and what each pattern is about', async () => {
    const { stuck, turn, obey } = inTheEnd('Ua');
    stuck.help();
    const { goals, asPicture, pieces } = stuck.lit.value!;
    expect([asPicture, goals!.map(({ piece }) => piece).sort(), pieces!.length]).toEqual([true, expect.arrayContaining(['DF']), 4]);
    const about = [stuck.hint.value];
    turn('R');
    expect(stuck.lit.value).toBeNull();
    for (let i = 0; stuck.next.value && i < 60; i++) {
      if (stuck.hint.value !== about.at(-1) && !stuck.next.value.wrong) about.push(stuck.hint.value);
      turn(formatTurn(parseTurn(stuck.next.value.text)));
    }
    expect(about).toEqual([HANDLES.Ua.idea, ...HANDLES.Ua.parts.slice(1).map(([, thought]) => thought)]);
    obey();
    // An OLL keeps only its yellow.
    const other = inTheEnd('OLL 27', { stands: { [itemOf('oll', 'OLL 27')]: 'learning' } });
    other.stuck.help();
    expect([other.stuck.lit.value!.colour, other.stuck.lit.value!.goals, other.stuck.hint.value]).toEqual(['D', undefined, HANDLES['OLL 27'].idea]);
  });

  it('writes it for how they hold it by then', async () => {
    const { stuck, wait, held, obey, cube } = inTheEnd('Ra');
    held.value = rotateHold(SOLVING_HOLD, 'y', 1);
    stuck.help(true);
    expect([stuck.name.value, stuck.shown.value!.walk.hold]).toEqual(['Ra perm', held.value]);
    held.value = rotateHold(SOLVING_HOLD, 'y', 2);
    expect([stuck.name.value, stuck.shown.value!.walk.hold]).toEqual(['Ra perm', held.value]);
    obey();
    expect(f2lSolved(cube.state) && oriented(cube.state)).toBe(true);
  });

  it('helps in the middle of the algorithm too, but not once they do something else', async () => {
    const { stuck, wait, turn, obey, cube } = inTheEnd('T');
    const own = formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)).split(' ');
    turn(own.slice(0, 6).join(' '));
    stuck.help(true);
    expect(stuck.shown.value!.done).toBe(6);
    obey();
    expect(isSolved(cube.state)).toBe(true);

    const other = inTheEnd('Ga');
    // T, as the first of two looks.
    other.turn(own.join(' '));
    expect([other.stuck.name.value, other.stuck.alg.value, other.said]).toEqual(['', null, []]);
    other.stuck.help();
    expect(other.stuck.name.value).toMatch(/^[A-Z][a-d]? perm$/);
    expect(other.stuck.name.value).not.toBe('Ga perm');
    other.obey();
    expect(isSolved(other.cube.state)).toBe(true);
  });
});

it('takes back the side that was turned, even if the one opposite is due', async () => {
  const { stuck, said, turn, wait } = inTheEnd('T');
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
    stuck.help(true);
    expect(['Line', 'L shape', 'Dot']).toContain(stuck.name.value);
    expect(afterName(said)[0]).not.toBe('');
    while (stuck.shown.value) obey();
    expect(f2lSolved(cube.state)).toBe(true);
    expect([stuck.helpedWith, stuck.name.value]).toEqual([['oll'], '']);
    stuck.help(true);
    obey();
    expect(f2lSolved(cube.state)).toBe(true);
  });

  it('names the case for whoever is learning it in one', async () => {
    const { stuck, wait, obey, cube, said } = inTheEnd('OLL 37', { stands: { 'oll:37': 'learning' } });
    stuck.help(true);
    // By what it looks like: nobody sees a number on the cube.
    expect([stuck.name.value, said]).toEqual(['Fish', [expect.stringMatching(/^Fish\. ./)]]);
    expect(stuck.lit.value).toMatchObject({ colour: 'D' });
    obey();
    expect(oriented(cube.state) && f2lSolved(cube.state)).toBe(true);
  });

  it('never says a number, and leaves only what tells the case in color until the next turn', async () => {
    for (const { id, step } of CASES) {
      const { stuck, wait, said, turn } = inTheEnd(id, { stands: { [itemOf(step, id)]: 'learning' } });
      stuck.help(true);
      expect(said, id).toHaveLength(1);
      expect(`${stuck.name.value} ${said[0]}`, id).not.toMatch(/O ?L ?L|\d/);
      expect(stuck.lit.value, id).not.toBeNull();
      expect(stuck.alg.value, id).toMatchObject({ done: 0 });
      turn(stuck.next.value!.text);
      expect(stuck.lit.value, id).toBeNull();
    }
    const { stuck, wait } = inTheEnd('OLL 37', { stands: { 'oll:27': 'good' } });
    stuck.help(true);
    expect(stuck.lit.value!.pieces).toEqual(['D', 'DF', 'DR', 'DB', 'DL']);
  });
});

it('forgets everything once the solve is over', async () => {
  const { stuck, hears } = inTheEnd('Jb');
  stuck.help(true);
  stuck.over();
  expect(hears()).toBe(false);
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
    const { idea, parts } = HANDLES[id];
    expect(readChunks(parts.map(([turns]) => turns).join(' ')).text, id).toBe(text);
    expect(idea.split(' ').length, id).toBeLessThanOrEqual(14);
    const { ideas } = handLesson(itemOf(step, id), { alg: 0, top: 1, front: SOLVING_HOLD.front, done: 0, from: applyTurns(readyState(caseOf(id)), "D'") }, {});
    expect(ideas.slice(1, 1 + parts.length).map(({ turns }) => turns.map((turn) => turn.text).join(' ')), id).toEqual(parts.map(([turns]) => turns));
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
        await wait(30_000);
        expect(stuck.name.value).toBe('');
        const before = said.length;
        say('help');
        await wait(10);
        names.push(stuck.name.value);
        expect(stuck.helping.value).toBe(true);
        const { walk } = stuck.shown.value!;
        obey();
        expect(readOut(afterName(said.slice(before))).length, stuck.name.value).toBeGreaterThanOrEqual(turnsIn(walk).filter(({ turns }) => turns.length).length);
        // It stops there, and explains nothing.
        expect([stuck.name.value, stuck.helping.value]).toEqual(['', false]);
      }
      expect(isOver()).toBe(true);
      expect(names[0]).toMatch(/^(Red|Green|Blue|Orange) edge$/);
      expect(names.slice(1, 3).every((name) => / pair$/.test(name))).toBe(true);
      expect(stuck.helpedWith.slice(0, 2)).toEqual(['cross', 'f2l']);
    }
  });

  it('keeps quiet while they look, and knows the way from wherever they are once they ask', async () => {
    const { stuck, said, cube, turn, wait, obey } = someone();
    const { state } = practiceAll(SOLVED, SOLVING_HOLD, true, () => 0.4);
    cube.state = applyTurns(state, "D'");
    stuck.startFrom(cube.state);
    turn('D');
    await wait(60_000);
    expect([said, stuck.name.value]).toEqual([[], '']);
    await stuck.giveHint();
    expect([stuck.name.value, stuck.alg.value]).toEqual([nextUp(cube.state, SOLVING_HOLD, true)!.name, null]);
    // Turning the top meanwhile is fine: the idea is the one from here.
    for (const top of ['D', 'D', 'D']) {
      turn(top);
      await wait(10);
      expect([stuck.hint.value, stuck.alg.value]).toEqual([expect.stringMatching(/./), null]);
    }
    expect(stuck.helpedWith).toEqual([]);
    stuck.help();
    await wait(10);
    expect(stuck.next.value).toMatchObject({ wrong: false });
    const { length } = open(cube.state);
    obey();
    expect([crossDone(cube.state), open(cube.state).length, said]).toEqual([true, length - 1, []]);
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

  it('marks where the edges of the cross go at any moment, also halfway through a turn and after a wrong one', async () => {
    let [waits, halves] = [0, 0];
    for (let seed = 1; seed < 40; seed++) for (const asks of ['help', 'hint'] as const) {
      const { stuck, cube, turn, wait } = someone();
      cube.state = scrambled(seed);
      if (crossDone(cube.state)) continue;
      stuck.ready(cube.state);
      const quarters = nextUp(cube.state, SOLVING_HOLD, false)!.walk.ideas.flatMap(({ turns }, i) => turns.flatMap((step) => step.turns)
        .flatMap((one) => (one.quarters === 2 ? [1, 2].map((half) => ({ ...one, quarters: 1 as const, i, half })) : [{ ...one, i, half: 0 }])));
      for (const [at, { half, i, ...one }] of quarters.entries()) {
        if (asks === 'help') stuck.help(); else await stuck.giveHint();
        await wait(10);
        const goals = stuck.lit.value?.goals ?? [];
        // White still has this far to go before the cross fits.
        const left = quarters.slice(at).reduce((sum, { face, quarters: by }) => sum + (face === 'U' ? by : 0), 0);
        for (const { piece, place, comesTo } of goals.filter((goal) => goal.comesTo)) {
          expect([seed, at, placeAfter(place, { face: 'U', quarters: left })]).toEqual([seed, at, piece]);
          const due = quarters.slice(at).filter((other) => other.i === i).reduce((sum, { quarters: by }) => sum + by, 0);
          expect(placeAfter(place, { face: 'U', quarters: due })).toBe(comesTo);
          waits++;
          if (half === 2) halves++;
        }
        if (at === 1 && one.face !== 'D') {
          // Someone else turns something else here. Then it's either told from there, or not at all.
          const other = someone();
          other.cube.state = scrambled(seed);
          other.stuck.ready(other.cube.state);
          other.turn(formatTurn(quarters[0]));
          for (const wrong of ['', 'D']) {
            other.turn(wrong);
            if (asks === 'help') other.stuck.help(); else await other.stuck.giveHint();
            await other.wait(10);
          }
          const marked = other.stuck.lit.value?.goals;
          if (marked) expect(marked).toEqual(nextUp(other.cube.state, SOLVING_HOLD, false)!.walk.ideas[0].lit.goals);
        }
        turn(formatTurn(one));
      }
      expect(crossDone(cube.state)).toBe(true);
    }
    expect(waits).toBeGreaterThan(20);
    expect(halves).toBeGreaterThan(3);
  });

  it('leads through a pair turn by turn: what happens now, out loud as well, and where the two pieces go', async () => {
    const count = { rode: 0, corner: 0, edge: 0 };
    for (let seed = 0; seed < 20; seed++) {
      const { stuck, cube, turn, wait, said } = someone();
      // With a side that's turned halfway around while it's open, too.
      const turned = ["D2 F' D' F D R' D2 R D L' D L D2 R D2 R2 D2 R", "D2 L' D' L D' R' D2 R2 D' R' D L D2 L2 D2 L"][seed];
      const { state } = turned ? { state: applyTurns(SOLVED, turned) } : practiceAll(SOLVED, SOLVING_HOLD, seed % 2 === 0, () => ((seed * 7) % 20) / 20);
      cube.state = state;
      stuck.startFrom(state);
      stuck.help(true);
      await wait(10);
      const name = stuck.name.value;
      expect([name, stuck.byIdea.value]).toEqual([expect.stringMatching(/ pair$/), true]);
      expect(said[0]).toBe(`${name.replace('-', ' ')}. ${spokenText(stuck.hint.value)}`);
      const left = open(state).length;
      for (let i = 0; i < 40 && stuck.name.value; i++) {
        const [hint, goals = [], next, done] = [stuck.hint.value, stuck.lit.value?.goals, parseTurn(stuck.next.value!.text), stuck.alg.value!.done];
        expect(hint).not.toBe('');
        for (const { piece, place } of goals) {
          count[piece.length === 3 ? 'corner' : 'edge']++;
          expect(placeOf(cube.state, piece)).not.toBe(place);
        }
        const [quarter, isHalf] = [{ ...next, quarters: next.quarters === 2 ? 1 as const : next.quarters }, next.quarters === 2];
        turn(formatTurn(quarter));
        await wait(10);
        if (!isHalf) continue;
        // Halfway it says the same, and what's marked has come along.
        expect([stuck.hint.value, stuck.alg.value!.done]).toEqual([hint, done]);
        const now = goals.map((goal) => (goal.rides === quarter.face ? { ...goal, place: placeAfter(goal.place, quarter) } : goal));
        expect(stuck.lit.value?.goals ?? []).toEqual(now);
        if (goals.some(({ rides }) => rides === quarter.face)) count.rode++;
      }
      expect(open(cube.state)).toHaveLength(left - 1);
      expect(said.some((line) => /\bprime\b|\btwo\b/.test(line))).toBe(false);
    }
    expect([count.rode > 0, count.corner > 50, count.edge > 50]).toEqual([true, true, true]);
  });

  it('goes on from wherever they are: with a side open, and after turns of their own', async () => {
    const { stuck, cube, turn, wait, obey, said } = someone();
    const { state } = practiceAll(SOLVED, SOLVING_HOLD, true, () => 0.7);
    cube.state = state;
    stuck.startFrom(state);
    turn('R');
    expect(crossDone(cube.state)).toBe(false);
    stuck.help(true);
    await wait(10);
    expect(stuck.name.value).toMatch(/ pair$/);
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
    stuck.help(true);
    await wait(60_000);
    expect([stuck.name.value, said, hears()]).toEqual([expect.stringMatching(/ edge$/), [], false]);
  });
});

describe('with the helper on', () => {
  const next = { on: true, when: 'next' } as const;
  const whenStuck = { on: true, when: 'stuck' } as const;

  it('says what to look for just before each step is done, once, and names the cases', async () => {
    for (const seed of [3, 17, 2_024, ...Array.from({ length: 12 }, (_, i) => i * 31 + 5)]) {
      const { stuck, said, cube, turn, wait } = someone({ helper: next, stands: Object.fromEntries(CASES.map(({ step, id }) => [itemOf(step, id), 'learning'])) });
      cube.state = scrambled(seed);
      stuck.ready(cube.state);
      await wait(60_000);
      expect(said).toEqual([]);
      const told: { pairs: number }[] = [];
      let heard = 0;
      const step = async (turns: string) => {
        for (const one of parseTurns(turns)) {
          turn(formatTurn(one));
          await wait(20);
          if (said.length > heard && !f2lSolved(cube.state)) told.push({ pairs: open(cube.state).length });
          heard = said.length;
        }
      };
      const way = ({ walk }: { walk: Walk }) => formatTurns(turnsIn(walk).flatMap(({ turns }) => turns));
      await step(way(nextUp(cube.state, SOLVING_HOLD, false)!));
      // While the cross goes in, it's the first pair.
      expect(said[0]).toMatch(/^Look for the \w+ \w+ pair\.$/);
      const start = open(cube.state).length;
      while (open(cube.state).length) {
        // They put in what it said. One that lies ready already isn't worth another look, so then it has gone on to the one after it.
        const slots = open(cube.state);
        const next = slots.find((slot) => stuck.coming.value === `Look for the ${pairName(slot)} pair`);
        // With the last one ready there's nothing to look for.
        if (!next) expect([stuck.coming.value, slots.length]).toEqual(['', 1]);
        await step(waysToSolve(cube.state, next ?? slots[0], SOLVING_HOLD)[0].turns);
        expect(open(cube.state).length).toBeLessThan(slots.length);
      }
      // One that lay ready, and was passed over, may come up once more.
      expect(said.length).toBeLessThanOrEqual(start + 2);
      // While the one before it was still open, not after.
      told.slice(1).forEach(({ pairs }, i) => expect(pairs).toBeGreaterThanOrEqual(start - i));
      expect(f2lSolved(cube.state)).toBe(true);
      const before = said.length;
      await wait(500);
      if (stuck.lit.value) expect(said.slice(before)).toEqual([`${stuck.coming.value.replace(/^([A-Z])([a-d]) /, (_, a, b) => `${a} ${b.toUpperCase()} `)}.`]);
      // It never shows turns nobody asked for, and nothing counts as helped.
      await wait(60_000);
      expect([stuck.name.value, stuck.alg.value, stuck.next.value, stuck.helpedWith]).toEqual(['', null, undefined, []]);
    }
  });

  it('says it again if they put in the pair it was to be', async () => {
    for (const at of [0.1, 0.4, 0.7]) {
      const { stuck, said, cube, turn, wait } = someone({ helper: next });
      cube.state = practiceAll(SOLVED, SOLVING_HOLD, true, () => at).state;
      stuck.startFrom(cube.state);
      await wait(20);
      const [slot, other] = open(cube.state).map((one) => ({ one, name: pairName(one) })).sort(({ name }) => (stuck.coming.value.includes(name) ? -1 : 1));
      expect(stuck.coming.value).toBe(`Look for the ${slot.name} pair`);
      // Another one first, and then the one that was said is still to come, or a better one from there.
      for (const { one } of [other, slot]) {
        const [way] = waysToSolve(cube.state, one, SOLVING_HOLD);
        for (const turned of parseTurns(way.turns)) { turn(formatTurn(turned)); await wait(20); }
        expect(open(cube.state)).not.toContain(one);
        expect(open(cube.state).some((left) => stuck.coming.value === `Look for the ${pairName(left)} pair`), stuck.coming.value).toBe(true);
      }
      expect(said.length).toBeLessThanOrEqual(4);
    }
  });

  it('names the case as soon as it is there, and answers whoever asks', async () => {
    const { stuck, said, wait, say, obey, hears, cube } = inTheEnd('T', { helper: next });
    await wait(300);
    const { length } = said;
    await wait(200);
    expect([stuck.coming.value, said.slice(length), stuck.name.value, stuck.alg.value]).toEqual(['T perm', ['T perm.'], '', null]);
    expect([stuck.lit.value !== null, hears()]).toEqual([true, true]);
    say('help');
    expect(stuck.alg.value).toMatchObject({ done: 0 });
    obey();
    await wait(1_000);
    expect([isSolved(cube.state), stuck.coming.value, stuck.name.value]).toEqual([true, '', '']);

    // Whoever knows it hears nothing more on the way.
    for (const { id, step, algs: [{ text }] } of CASES) {
      const own = inTheEnd(id, { helper: next, stands: { [itemOf(step, id)]: 'good' } });
      await own.wait(500);
      const count = own.said.length;
      const { value } = own.stuck.coming;
      expect(value, id).not.toBe('');
      for (const one of parseTurns(formatTurns(algTurns(text, SOLVING_HOLD)))) {
        if (own.cube.state !== SOLVED) expect([own.stuck.coming.value, own.said.length], id).toEqual([value, count]);
        own.turn(formatTurn(one));
        await own.wait(150);
      }
    }

    const gone = inTheEnd('T', { helper: next });
    await gone.wait(500);
    expect(gone.stuck.lit.value).not.toBeNull();
    gone.stuck.over();
    expect([gone.stuck.lit.value, gone.stuck.coming.value]).toEqual([null, '']);
  });

  it('for when they are stuck, says nothing until they have been still for a while', async () => {
    const { stuck, said, wait, hears, turn } = inTheEnd('Jb', { helper: whenStuck });
    await wait(3_900);
    expect([stuck.name.value, said]).toEqual(['', []]);
    await wait(200);
    expect([stuck.name.value, said, hears(), stuck.alg.value?.done, stuck.helpedWith]).toEqual(['Jb perm', ['J B perm.'], true, 0, ['pll']]);
    await wait(60_000);
    expect(said).toHaveLength(1);
    // Whoever has another way in mind isn't told to take it back.
    turn('F B L F B L');
    expect(stuck.next.value).toBeUndefined();
    expect(said).toHaveLength(1);

    const known = inTheEnd('Jb', { helper: whenStuck, stands: { 'pll:Jb': 'good' } });
    await known.wait(6_900);
    expect(known.said).toEqual([]);
    await known.wait(200);
    expect(known.said).toEqual(['J B perm.']);
  });

  it('for every step, shows and says the way from before the first turn to the last, and another way as soon as that is chosen', async () => {
    const helper = signal<Helper>({ on: true, when: 'every' });
    const { stuck, said, cube, obey, wait } = someone({ helper });
    cube.state = scrambled(7);
    stuck.ready(cube.state);
    await wait(10);
    expect([stuck.helping.value, stuck.asked.value, stuck.next.value !== undefined, said.length]).toEqual([true, false, true, 1]);
    const names = new Set<string>();
    for (let i = 0; i < 40 && !isSolved(cube.state); i++) {
      names.add(stuck.name.value);
      obey();
      await wait(10);
    }
    // The last layer follows the last pair without a wait.
    expect([isSolved(cube.state), [...names].filter((name) => name.endsWith('pair')).length, said.length > 8]).toEqual([true, 4, true]);
    expect(stuck.asked.value).toBe(false);
    // In the middle of the next one they'd rather only be told when they're stuck.
    stuck.over();
    cube.state = scrambled(8);
    stuck.ready(cube.state);
    await wait(10);
    expect(stuck.helping.value).toBe(true);
    helper.value = { on: true, when: 'stuck' };
    expect([stuck.helping.value, stuck.name.value, stuck.next.value]).toEqual([false, '', undefined]);
    helper.value = { on: true, when: 'every' };
    await wait(10);
    expect([stuck.helping.value, stuck.next.value !== undefined]).toEqual([true, true]);
    helper.value = { on: false, when: 'every' };
    expect([stuck.helping.value, stuck.name.value]).toEqual([false, '']);
  });

  it('for when they are stuck, waits longer while they look for a pair, and never speaks before the first turn', async () => {
    const { stuck, said, cube, turn, wait, obey } = someone({ helper: whenStuck });
    const { state } = practiceAll(SOLVED, SOLVING_HOLD, true, () => 0.4);
    cube.state = applyTurns(state, "D'");
    stuck.ready(cube.state);
    await wait(120_000);
    expect(said).toEqual([]);
    turn('D');
    await wait(5_900);
    expect(said).toEqual([]);
    await wait(200);
    const { name } = nextUp(cube.state, SOLVING_HOLD, true)!;
    expect(said).toEqual([`${name.replace('-', ' ')}.`]);
    const { length } = open(cube.state);
    obey();
    expect([open(cube.state).length, said.length, stuck.helpedWith]).toEqual([length - 1, 1, []]);
  });
});

it('does a PLL that never went right in two looks: the corners, then the edges', async () => {
  for (const { id, step } of CASES) {
    if (step !== 'pll') continue;
    const { stuck, cube, obey } = inTheEnd(id, { stands: { [itemOf(step, id)]: 'never' } });
    const names: string[] = [];
    for (let i = 0; i < 3 && !isSolved(cube.state); i++) {
      stuck.help();
      if (stuck.name.value) names.push(stuck.name.value);
      obey();
    }
    expect(['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(cube.state, top))), `${id} ${names}`).toBe(true);
    const edges = ['Ua perm', 'Ub perm', 'H perm', 'Z perm'];
    if (edges.includes(`${id} perm`)) expect(names).toEqual([`${id} perm`]);
    else {
      expect(['T perm', 'Y perm'], id).toContain(names[0]);
      names.slice(1).forEach((name) => expect(edges, id).toContain(name));
    }
  }
});
