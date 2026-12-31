import type { VNode } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spokenTurns } from '../src/app/bites';
import { patternsOf } from '../src/app/coached';
import type { Coached } from '../src/app/coached';
import { itemOf } from '../src/app/coaches';
import { CROSS_PIECES, handLesson, turnsIn } from '../src/app/walks';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns, invertTurns, parseTurn } from '../src/cube/state';
import { TRIGGERS, namedBy, namesOf, titled, triggerOf } from '../src/cube/triggers';
import { CASES, caseOf, readChunks, recipe } from '../src/lastlayer';
import { seeded } from '../src/review/synthetic';
import type { ItemId, NextTask, Task } from '../src/training';
import { LARGEST, SMALLEST_IN_ONE, fitLine, fitTurns, groupWidth } from '../src/ui/fit';
import { Patterns } from '../src/ui/Patterns';
import { Hands, setUp } from './practice-bench';

const groups = (...texts: string[]) => texts.map((text) => text.split(' '));
const T_PERM = groups("R U R' U'", "R' F", "R2 U' R' U'", "R U R' F'");

/** Every case's first algorithm in the brackets it's taught in, from the side it's taught from. */
const TAUGHT = CASES.map((it) => {
  const step = it.step as 'oll' | 'pll';
  const start = applyTurns(SOLVED, invertTurns(formatTurns(algTurns(caseOf(it.id).algs[0].text, SOLVING_HOLD))));
  return { id: it.id, groups: patternsOf(step, handLesson(itemOf(step, it.id), { alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from: start }, {})) };
});

describe('the list of triggers', () => {
  it('has every one once, with a name for a sentence and a short one for above a bracket', () => {
    expect(new Set(TRIGGERS.map(({ turns }) => turns)).size).toBe(TRIGGERS.length);
    expect(new Set(TRIGGERS.map(({ short }) => short)).size).toBe(TRIGGERS.length);
    for (const { turns, name, short } of TRIGGERS) {
      expect(turns, name).toMatch(/^(?:[URFDLBrl](?:2|')?)(?: [URFDLBrl](?:2|')?)+$/);
      // What they call them: sexy and sledge, not the whole word.
      expect(short, name).not.toMatch(/move|hammer/);
      expect(name.replace('sledgehammer', 'sledge').replace(' move', '').replace(' backwards', ' back'), name).toBe(short);
    }
    expect([triggerOf("R U R' U'")?.short, triggerOf("R' F R F'")?.short, triggerOf("L' U' L U")?.short]).toEqual(['sexy', 'sledge', 'left sexy']);
  });

  it('fits above four turns at the smallest size on a narrow phone', () => {
    for (const { turns, short } of TRIGGERS) {
      const bracket = groupWidth(turns.split(' ')) * SMALLEST_IN_ONE;
      // Small writing is 11px high, and its letters about half as wide.
      expect(short.length * 11 * 0.56, short).toBeLessThanOrEqual(bracket);
    }
  });

  it('is the one that sentences and reading aloud use as well', () => {
    for (const trigger of TRIGGERS) expect(readChunks(trigger.turns).chunks, trigger.name).toEqual([{ text: trigger.turns, name: trigger.name }]);
    expect(recipe(readChunks("R U R' U' R' F R F'"))).toBe('Sexy move, sledgehammer');
    expect(titled(triggerOf("R' F R F'")!)).toBe('Sledgehammer');
    const said = TRIGGERS.filter((trigger) => trigger.said);
    expect(said.map(({ name }) => name)).toEqual(['sexy move']);
    for (const { turns, name } of said) expect(spokenTurns(['F', ...turns.split(' '), "F'"])).toBe(`F, ${name}, F prime`);
    // The others are read out turn by turn.
    expect(spokenTurns("R' F R F'".split(' '))).toBe('R prime, F, R, F prime');
  });
});

describe('the name above a bracket', () => {
  it('stands above a bracket that is a trigger, and no other', () => {
    expect(namesOf(T_PERM)).toEqual(['sexy', undefined, undefined, undefined]);
    expect(namesOf(groups("R U R' U'", "R' F R F'"))).toEqual(['sexy', 'sledge']);
    // Only begun, another end, one turn more: that's not it.
    for (const turns of ["R' F", "R U R' F'", "R U R' U' D", "F R U R' U' F'", "R U R'", "R U2 R'"]) expect(namedBy(turns), turns).toBeUndefined();
    // As it's written on screen.
    expect(namedBy(['R′', 'F', 'R', 'F′'])?.short).toBe('sledge');
  });

  it('knows backwards, left and wide ones by what they are called', () => {
    expect(namesOf(groups("U R U' R'", "L' U' L U", "r U R' U'", "F R' F' R", "r' F R F'"))).toEqual(['sexy back', 'left sexy', 'wide sexy', 'sledge back', 'wide sledge']);
    expect(namesOf(groups("R U R' U R U2 R'", "R U2 R' U' R U' R'"))).toEqual(['Sune', 'Antisune']);
  });

  it('stays when the top or the whole cube is turned first in the same bracket', () => {
    expect(namesOf(groups("U2 R U R' U'", "y R' F R F'", "U' R U R' U'"))).toEqual(['sexy', 'sledge', 'sexy']);
    // That's a trigger of its own, and a turn of another side before one isn't lining up.
    expect([namedBy("U R U' R'")?.short, namedBy("F R U R' U'"), namedBy("D R U R' U'")]).toEqual(['sexy back', undefined, undefined]);
    // In a sentence it's only the trigger itself.
    expect(triggerOf("U2 R U R' U'")).toBeUndefined();
  });

  it('is there for 23 of the 78 algorithms as they are taught, without any of them being regrouped', () => {
    const named = TAUGHT.filter((one) => namesOf(one.groups).some(Boolean));
    expect([TAUGHT.length, named.length]).toEqual([78, 23]);
    const of = (id: string) => namesOf(TAUGHT.find((one) => one.id === id)!.groups).map((name) => name ?? '');
    expect([of('T'), of('Y'), of('OLL 33'), of('OLL 24')]).toEqual([['sexy', '', '', ''], ['', '', 'sexy', 'sledge'], ['sexy', 'sledge'], ['wide sexy', 'wide sledge']]);
    // A trigger inside another grouping has no name: the brackets are what's taught.
    expect([of('OLL 45'), of('OLL 48'), of('Gd')]).toEqual([[''], ['', ''], ['', '', '', '']]);
  });

  it('is drawn inside its bracket, and the turns are the same with and without it', () => {
    const [named, plain] = bracketsIn(Patterns({ groups: T_PERM, size: 24, at: 5 }));
    expect([named.name, plain.name]).toEqual(['sexy', undefined]);
    expect([named.turns, plain.turns]).toEqual([['R', 'U', 'R′', 'U′'], ['R′', 'F']]);
    // Whoever can't see it hears it.
    expect((Patterns({ groups: T_PERM, size: 24 }) as VNode<{ 'aria-label': string }>).props['aria-label']).toMatch(/^sexy: R, U, R prime, U prime; R prime, F;/);
  });
});

/** What a drawn row of brackets holds: for each bracket its name and turns with their marks, and `break` where a new line begins. */
function bracketsIn(row: unknown): { name?: string; turns: string[]; marks: (string | undefined)[]; breakBefore: boolean }[] {
  const all = (node: unknown): VNode<Record<string, unknown>>[] => (Array.isArray(node) ? node.flatMap(all) : node && typeof node === 'object' ? [node as VNode<Record<string, unknown>>] : []);
  const brackets: ReturnType<typeof bracketsIn> = [];
  let breakBefore = false;
  for (const child of all((row as VNode<{ children: unknown }>).props.children)) {
    if (child.props.class === 'pattern-break') { breakBefore = true; continue; }
    expect(child.props.class).toBe('pattern');
    const inside = all(child.props.children);
    const turns = inside.filter(({ props }) => props.class !== 'pattern-name');
    brackets.push({
      name: inside.find(({ props }) => props.class === 'pattern-name')?.props.children as string | undefined,
      turns: turns.map(({ props }) => props.children as string), marks: turns.map(({ props }) => props['data-mark'] as string | undefined), breakBefore,
    });
    breakBefore = false;
  }
  return brackets;
}

describe('the whole algorithm on one line', () => {
  /** What's left of the screen for it: all but 8px at each side. */
  const ROOMS = { 'a phone 402 wide': 386, 'a phone 375 wide': 359 };

  it('is as large as the width allows, and never larger than the largest', () => {
    expect(fitTurns(groups("R U R' U'", "R' F R F'"), 386)).toEqual({ size: LARGEST });
    const { size, first } = fitTurns(T_PERM, 386);
    expect(first).toBeUndefined();
    expect(size).toBeGreaterThanOrEqual(SMALLEST_IN_ONE);
    expect(size * T_PERM.map(groupWidth).reduce((sum, width) => sum + width + 0.24, -0.24)).toBeLessThanOrEqual(386);
    // Less room, smaller letters.
    expect([fitLine([10], 200).size, fitLine([10], 300).size]).toEqual([20, 30]);
    expect(fitLine([5, 5], 300, { most: 24 }).size).toBe(24);
    // One bracket can't be broken, however long.
    expect(fitLine([30], 300)).toEqual({ size: 10 });
  });

  it.each(Object.entries(ROOMS))('breaks a long one in two between brackets, on %s', (_, room) => {
    for (const { id, groups: taught } of TAUGHT) {
      const widths = taught.map(groupWidth);
      const { size, first } = fitLine(widths, room);
      const width = (from: number, to: number) => widths.slice(from, to).reduce((sum, one) => sum + one, 0) + (to - from - 1) * 0.24;
      if (first === undefined) {
        expect(size, id).toBeGreaterThanOrEqual(SMALLEST_IN_ONE);
        expect(size * width(0, widths.length), id).toBeLessThanOrEqual(room);
        continue;
      }
      // Whole brackets on both lines, and both fit. On one line it would have been too small.
      expect(Number.isInteger(first) && first >= 1 && first < taught.length, id).toBe(true);
      expect(Math.max(width(0, first), width(first, widths.length)) * size, id).toBeLessThanOrEqual(room);
      expect(room / width(0, widths.length), id).toBeLessThan(SMALLEST_IN_ONE);
      expect(size, id).toBeGreaterThan(SMALLEST_IN_ONE);
      // No other place between two brackets leaves a shorter longest line.
      for (let i = 1; i < widths.length; i++) expect(Math.max(width(0, i), width(i, widths.length)), id).toBeGreaterThanOrEqual(Math.max(width(0, first), width(first, widths.length)) - 1e-9);
    }
  });

  it('keeps the short ones on one line and breaks the longest on both phones', () => {
    const broken = (room: number) => TAUGHT.filter((one) => fitTurns(one.groups, room).first).map(({ id }) => id);
    for (const room of Object.values(ROOMS)) {
      expect(broken(room)).toEqual(expect.arrayContaining(['E', 'F', 'Na', 'Nb', 'Y']));
      for (const short of ['H', 'Ua', 'Ub', 'OLL 33', 'OLL 45', 'OLL 27']) expect(broken(room), short).not.toContain(short);
    }
    // Their phone shows the T perm and every OLL on one line.
    expect(broken(386).filter((id) => id === 'T' || id.startsWith('OLL'))).toEqual([]);
    expect(fitTurns(TAUGHT.find(({ id }) => id === 'Na')!.groups, 359)).toMatchObject({ first: 3 });
  });

  it('draws the break as a new line before a bracket, with every turn still there', () => {
    const { groups: na } = TAUGHT.find(({ id }) => id === 'Na')!;
    const drawn = bracketsIn(Patterns({ groups: na, size: 28, at: 7, breakAt: 3 }));
    expect(drawn.map(({ breakBefore }) => breakBefore)).toEqual([false, false, false, true, false, false]);
    expect(drawn.map(({ turns }) => turns.join(' ').replaceAll('′', "'"))).toEqual(na.map((turns) => turns.join(' ')));
    expect(bracketsIn(Patterns({ groups: na, size: 28, at: 7 })).some(({ breakBefore }) => breakBefore)).toBe(false);
  });

  it('marks the turns that are made, the one that is due and the ones to come', () => {
    const marks = bracketsIn(Patterns({ groups: T_PERM, size: 24, at: 5 })).flatMap((bracket) => bracket.marks);
    expect(marks).toEqual([...Array<string>(5).fill('done'), 'due', ...Array<string>(8).fill('coming')]);
    expect(bracketsIn(Patterns({ groups: T_PERM, size: 24 })).flatMap((bracket) => bracket.marks).every((mark) => mark === undefined)).toBe(true);
  });
});

describe('the highlighted turn', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    vi.spyOn(Math, 'random').mockImplementation(seeded(2));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const tasks = (...list: Task[]): NextTask => () => list.shift() ?? null;
  async function learning(item: ItemId) {
    const { training } = await setUp();
    const coached = training.practise({ next: tasks({ item, mode: 'learn' }), lit: { pieces: CROSS_PIECES } });
    const hands = new Hands(coached);
    await hands.setUp();
    return { coached, hands, practice: coached.practice };
  }
  /** The step of the algorithm that the line highlights, and the turn that the arrow on the cube shows. */
  function lineAndArrow(coached: Coached) {
    const [alg, { walk }] = [coached.alg.value!, coached.shown.value!];
    const step = turnsIn(walk)[walk.before.length + alg.done];
    const [hint] = coached.practice.hint.value;
    return { text: alg.patterns.flat()[alg.done], step, hint, arrow: coached.next.value.middle ?? parseTurn(hint.text), done: alg.done };
  }
  const OPPOSITE: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
  /** A turn of the whole cube isn't reported: the arrow is on the turn after it already. */
  const isWhole = (text: string) => /^[xyz]/.test(text);

  it.each([
    ['a perm of sides with a double turn', 'pll:T'], ['slices', 'pll:H'], ['slices both ways', 'pll:Ua'], ['wide turns', 'oll:24'],
    ['a wide turn at the end', 'oll:7'], ['the whole cube rolled first', 'pll:Aa'], ['the whole cube turned in the middle', 'pll:V'],
  ] as const)('is the turn that the arrow shows, a quarter at a time: %s', async (_, item) => {
    const { coached, hands, practice } = await learning(item);
    const seen: string[] = [];
    const slices = new Set<string>();
    let turns = 0;
    while (practice.hint.value.length) {
      const { text, step, hint, arrow, done } = lineAndArrow(coached);
      expect(hint.wrong, text).toBeFalsy();
      if (seen.at(-1) !== `${done} ${text}`) seen.push(`${done} ${text}`);
      // What the arrow shows is a turn of the step that's highlighted: the side, or one of the two that a slice is to the cube.
      const shown = isWhole(text) ? turnsIn(coached.shown.value!.walk).slice(coached.shown.value!.walk.before.length + done).find((one) => one.turns.length)! : step;
      const { middle } = coached.next.value;
      // A wide turn is drawn as the hand makes it: two layers from the side opposite to the one that the cube reports.
      if (middle?.wide) expect([text[0], shown.turns.map(({ face }) => face)], `${text} at ${done}`).toEqual([expect.stringMatching(/[rludfb]/), [OPPOSITE[arrow.face]]]);
      else expect(shown.turns.map(({ face }) => face), `${text} at ${done}`).toContain(arrow.face);
      // A slice has one arrow on the middle layer.
      if (middle?.middle) expect(text[0], text).toMatch(/[MSE]/);
      if (/^[MSE]/.test(text)) slices.add(`${done} ${middle?.middle ? 'middle' : 'side'}`);
      // One quarter of what's due, as the cube reports a double turn.
      const [due] = practice.ahead;
      await hands.turn(formatTurns([{ face: due.face, quarters: due.quarters === 2 ? 1 : due.quarters }]));
      expect(++turns).toBeLessThan(60);
    }
    // Every turn of the algorithm was highlighted once and in order. Without a gyro, the turn after one of the whole cube
    // is made while that one is still highlighted: nothing says that the cube was turned.
    const all = coached.alg.value!.patterns.flat();
    // Rolling it back at the very end is no turn to wait for.
    const last = all.findLastIndex((text) => !isWhole(text));
    expect(seen).toEqual(all.map((text, i) => `${i} ${text}`).filter((_, i) => i <= last && (i === 0 || !isWhole(all[i - 1]))));
    expect(coached.alg.value!.done).toBe(all.length);
    // A slice begins with its own arrow, each time.
    for (const [i, text] of all.entries()) if (/^[MSE]/.test(text)) expect(slices, `${text} at ${i}`).toContain(`${i} middle`);
  });

  it('waits where it was while a wrong turn is taken back, and goes on from there', async () => {
    for (const [item, wrong] of [['pll:T', 'B'], ['pll:H', 'F'], ['oll:24', 'B2']] as const) {
      const { coached, hands, practice } = await learning(item);
      for (let i = 0; i < 3; i++) await hands.turn(practice.hint.value[0].text);
      const before = lineAndArrow(coached);
      await hands.turn(wrong);
      // The arrow shows the way back, in red. The line keeps its place, and the page takes the highlight away meanwhile.
      const [undo] = practice.hint.value;
      expect([undo.wrong, coached.alg.value!.done], item).toEqual([true, before.done]);
      await hands.turn(undo.text);
      if (wrong.endsWith('2')) expect(practice.hint.value[0].wrong, item).toBeFalsy();
      const after = lineAndArrow(coached);
      expect([after.done, after.text, after.hint.wrong ?? false, after.arrow], item).toEqual([before.done, before.text, false, before.arrow]);
      await hands.followHints();
      expect(coached.alg.value!.done, item).toBe(coached.alg.value!.patterns.flat().length);
    }
  });
});
