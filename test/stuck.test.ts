import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemOf } from '../src/app/coaches';
import { Stuck, bitesOf, spokenTurn } from '../src/app/stuck';
import { caseWalk, turnsIn } from '../src/app/walks';
import { CUE_SETTINGS } from '../src/cues';
import { type Hold, SOLVING_HOLD, algTurns, rotateHold } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns, isSolved, parseTurn, parseTurns } from '../src/cube/state';
import { type CaseId, CASES, caseOf, f2lSolved, oriented } from '../src/lastlayer';
import type { CaseRecord, ItemId, Standing } from '../src/training';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Someone in the last layer of a solve, with one case on top after the first turn. */
function inTheEnd(id: CaseId, { stands = {}, voice = true, hold = SOLVING_HOLD }: { stands?: Record<string, Standing>; voice?: boolean; hold?: Hold } = {}) {
  const said: string[] = [];
  let heard: (() => void) | null = null;
  const records = new Map(CASES.map(({ step, id: one }) => itemOf(step, one)).map((item) => [item, { item, standing: stands[item] ?? 'never', clean: 0 } as CaseRecord]));
  const stuck = new Stuck({
    cues: {
      settings: { ...CUE_SETTINGS, voice, listen: true },
      talk: (words, over) => { if (words) said.push(words); over?.(); },
      listen: (listener) => { heard = listener; },
    },
    link: { hold: signal<Hold | null>(hold), asked: signal(SOLVING_HOLD) },
    training: () => ({ records: signal<ReadonlyMap<ItemId, CaseRecord>>(records), taught: signal({}) }),
  });
  const cube = { state: '' };
  const turn = (turns: string) => {
    for (const one of parseTurns(turns)) for (let i = 0; i < (one.quarters === 2 ? 2 : 1); i++) {
      const quarter = one.quarters === 2 ? { ...one, quarters: 1 as const } : one;
      cube.state = applyTurn(cube.state, quarter);
      stuck.turn(quarter, cube.state);
    }
  };
  // The last pair goes in with this.
  const last = "R U R'";
  const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf(id).algs[0].text, SOLVING_HOLD))));
  cube.state = applyTurns(start, invertTurns(last));
  turn(last);
  /** Turns whatever it shows until there's nothing more. */
  const obey = () => { for (let i = 0; stuck.next.peek() && i < 60; i++) turn(formatTurn(parseTurn(stuck.next.peek()!.text))); };
  return { stuck, said, cube, turn, obey, say: () => heard?.(), hears: () => heard !== null, wait: (ms: number) => vi.advanceTimersByTime(ms) };
}

describe('being stuck on a PLL', () => {
  it('says its name once, and nothing before that', () => {
    const { stuck, said, wait, hears } = inTheEnd('Jb');
    wait(3_900);
    expect([stuck.name.value, said, hears()]).toEqual(['', [], false]);
    wait(200);
    expect([stuck.name.value, said, hears()]).toEqual(['Jb perm', ['J B perm.'], true]);
    wait(30_000);
    expect(said).toHaveLength(1);
    expect(stuck.shown.value).toBeNull();
    expect(stuck.helpedWith).toEqual([]);
  });

  it('keeps quiet about what they do well, and with the voice off', () => {
    for (const options of [{ stands: { 'pll:Jb': 'good' as const } }, { voice: false }]) {
      const { stuck, said, wait } = inTheEnd('Jb', options);
      wait(20_000);
      expect([stuck.name.value, said]).toEqual(['', []]);
    }
  });

  it('walks through it when they say help, a few turns at a time', () => {
    const { stuck, said, say, wait, obey, cube, hears } = inTheEnd('T');
    wait(4_100);
    say();
    expect(stuck.helpedWith).toEqual(['pll']);
    expect(hears()).toBe(false);
    expect(stuck.shown.value!.done).toBe(0);
    expect(said.at(-1)).toBe('R, U, R prime, U prime.');
    obey();
    expect(isSolved(cube.state)).toBe(true);
    expect([stuck.name.value, stuck.shown.value, stuck.next.value]).toEqual(['', null, undefined]);
    // Every turn once, in order.
    const spoken = said.slice(1).join(' ').replaceAll('.', ',').split(', ').map((one) => one.replace(',', '')).filter(Boolean);
    expect(spoken).toEqual(turnsIn(caseWalk('pll:T')).map(({ text }) => spokenTurn(text)));
  });

  it('works for every PLL, from every side and after any turn of the top', () => {
    for (const { step, id } of CASES) for (const quarters of [0, 1, 2, 3] as const) {
      if (step !== 'pll') continue;
      const hold = quarters ? rotateHold(SOLVING_HOLD, 'y', quarters) : SOLVING_HOLD;
      const { stuck, turn, wait, obey, cube } = inTheEnd(id, { hold });
      if (quarters) turn(`D${['', '', '2', "'"][quarters]}`);
      wait(4_100);
      stuck.help();
      expect(stuck.shown.value!.walk.hold, id).toEqual(hold);
      obey();
      expect(['', 'D', 'D2', "D'"].some((top) => isSolved(applyTurns(cube.state, top))), `${id} ${quarters}`).toBe(true);
    }
  });

  it('says how to go back after a wrong turn, and then goes on', () => {
    const { stuck, said, turn, wait, obey, cube } = inTheEnd('T');
    wait(4_100);
    stuck.help();
    turn(stuck.next.value!.text);
    turn('F');
    expect(stuck.next.value).toMatchObject({ text: "F'", wrong: true });
    expect(said.at(-1)).toMatch(/^Go back\. . prime\.$/);
    turn("F'");
    expect(said.at(-1)).toBe('U, R prime, U prime.');
    obey();
    expect(isSolved(cube.state)).toBe(true);
  });

  it('says it again when nothing is turned', () => {
    const { stuck, said, wait } = inTheEnd('T');
    wait(4_100);
    stuck.help();
    const count = said.length;
    wait(6_100);
    expect(said.slice(count)).toEqual([said[count - 1]]);
  });

  it('helps in the middle of the algorithm too, but not once they do something else', () => {
    const { stuck, wait, turn, obey, cube } = inTheEnd('T');
    const own = formatTurns(algTurns(caseOf('T').algs[0].text, SOLVING_HOLD)).split(' ');
    turn(own.slice(0, 6).join(' '));
    wait(3_100);
    expect(stuck.name.value).toBe('T perm');
    stuck.help();
    expect(stuck.shown.value!.done).toBe(6);
    obey();
    expect(isSolved(cube.state)).toBe(true);

    const other = inTheEnd('Ga');
    other.wait(4_100);
    expect(other.stuck.name.value).toBe('Ga perm');
    // T, as the first of two looks.
    other.turn(own.join(' '));
    expect(other.stuck.name.value).toBe('');
  });
});

describe('being stuck on an OLL', () => {
  it('names the edges for whoever does it in two looks, and then the corners', () => {
    const { stuck, wait, obey, cube, said } = inTheEnd('OLL 37', { stands: { 'oll:27': 'good' } });
    wait(4_100);
    expect(['Line', 'L', 'Dot']).toContain(stuck.name.value);
    stuck.help();
    const [first] = said.slice(1);
    expect(first).toBeTruthy();
    while (stuck.shown.value) obey();
    expect(f2lSolved(cube.state)).toBe(true);
    expect(stuck.helpedWith).toEqual(['oll']);
    wait(4_100);
    if (!oriented(cube.state) && stuck.name.value) {
      stuck.help();
      obey();
    }
    expect(f2lSolved(cube.state)).toBe(true);
  });

  it('names the case for whoever is learning it in one', () => {
    const { stuck, wait, obey, cube } = inTheEnd('OLL 37', { stands: { 'oll:37': 'learning' } });
    wait(4_100);
    expect(stuck.name.value).toBe('OLL 37');
    stuck.help();
    obey();
    expect(oriented(cube.state) && f2lSolved(cube.state)).toBe(true);
  });
});

it('forgets everything once the solve is over', () => {
  const { stuck, wait } = inTheEnd('Jb');
  wait(4_100);
  stuck.help();
  stuck.over();
  expect([stuck.name.value, stuck.shown.value, stuck.next.value, stuck.helpedWith]).toEqual(['', null, undefined, []]);
});

it('says turns as a person would', () => {
  expect(["R", "R'", 'R2', "R2'", 'r', "Rw'", 'M2', 'x', "y'"].map(spokenTurn))
    .toEqual(['R', 'R prime', 'R two', 'R two', 'wide R', 'wide R prime', 'M two', 'roll it away from you', 'bring the left side to the front']);
});

it('never says more at once than fits in a head', () => {
  for (const { step, id } of CASES) {
    const walk = caseWalk(itemOf(step, id));
    const bites = bitesOf(walk);
    expect(Math.max(...bites.map(({ from, to }) => to - from)), id).toBeLessThanOrEqual(6);
    expect([bites[0].from, bites.at(-1)!.to]).toEqual([0, turnsIn(walk).length]);
    bites.slice(1).forEach(({ from }, i) => expect(from).toBe(bites[i].to));
  }
});
