import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns, formatTurns } from '../src/cube/state';
import { type Case, OLL, PLL, algorithms, edgeLook, f2lSolved, lineUp, oriented, readyState } from '../src/lastlayer';

/** The top layer by place, for yellow up and green in front, typed by hand. */
const TOP = [35, 34, 33, 32, 31, 30, 29, 28, 27];
const SIDES = [[26, 25, 24], [44, 43, 42], [53, 52, 51], [17, 16, 15]];
const PLACES = ['in front', 'on the right', 'at the back', 'on the left'];
const TO = ['to the front', 'to the right', 'to the back', 'to the left'];
const CORNERS: Record<string, number> = { 'back-left': 0, 'back-right': 2, 'front-left': 6, 'front-right': 8 };
const EDGES: Record<string, number> = { back: 1, left: 3, right: 5, front: 7 };
/** Which corners lie on a side, in the same order as SIDES. */
const ON = [[6, 8], [2, 8], [0, 2], [0, 6]];
const turned = (state: string, by: number) => applyTurns(state, 'D '.repeat(by));
const TURNS = [1, 2, 3] as const;

/** Every case with its top turned away, and the turn that brings it back. */
const views = (cases: readonly Case[]) => cases.flatMap((c) => TURNS.map((top) => ({ c, top, ready: readyState(c), now: turned(readyState(c), 4 - top) })));

describe('lining up the top', () => {
  it('names the side where a PLL has its headlights, bar or blocks now, and the turn that puts them right', () => {
    for (const { c, top, ready, now } of views(PLL)) {
      const text = lineUp(c, now, top);
      const sides = SIDES.map((side) => side.map((i) => now[i]));
      const is = {
        bar: ([a, b, z]: string[]) => a === b && b === z, lights: ([a, b, z]: string[]) => a === z && a !== b,
        left: ([a, b, z]: string[]) => a === b && b !== z, right: ([a, b, z]: string[]) => b === z && a !== b,
      };
      const [, what, where, turn] = /^(Bar|Headlights|Two blocks meet|Two blocks,|Nothing matches|A block on every side) ?(.*)\. Top (once|twice|to the left|to the right)\.$/.exec(text)!;
      const at = PLACES.indexOf(where);
      const isTrue = what === 'Bar' ? is.bar(sides[at])
        : what === 'Headlights' ? (where === 'all around' ? sides.every(is.lights) : is.lights(sides[at]))
          : what === 'Nothing matches' ? sides.every((side) => !Object.values(is).some((has) => has(side)))
            : what === 'A block on every side' ? sides.every((side) => is.left(side) || is.right(side))
              : what === 'Two blocks,' ? where.split(' and ').every((one) => { const side = sides[PLACES.indexOf(one)]; return is.left(side) || is.right(side); })
                : ON.every((_, i) => (where === Object.keys(CORNERS).find((name) => ON[i].includes(CORNERS[name]) && ON[(i + 1) % 4].includes(CORNERS[name]))) === (is.right(sides[i]) && is.left(sides[(i + 1) % 4])));
      expect([c.id, text, isTrue]).toEqual([c.id, text, true]);
      // U takes the front to the left.
      const by: number[] = { once: [1, 3], twice: [2], 'to the left': [1], 'to the right': [3] }[turn]!;
      const isReady = (state: string) => [0, 1, 2, 3].some((colours) => SIDES.flat().every((i) => 'FLBR'[('FLBR'.indexOf(ready[i]) + colours) % 4] === state[i]));
      // It never has to be turned if it looks the same from here.
      if (isReady(now)) continue;
      for (const one of by) expect([c.id, text, isReady(turned(now, one))]).toEqual([c.id, text, true]);
    }
  });

  it('says where an OLL’s shape belongs so that only the right turn fits', () => {
    const all = views(OLL);
    /** Reads the place back into the stickers of this cube. */
    const fits = (text: string, state: string): boolean => {
      const top = TOP.map((i) => state[i] === 'D');
      const yellow = (side: number) => SIDES[side].map((i) => (state[i] === 'D' ? 'Y' : '.')).join('');
      const corners = [0, 2, 6, 8].filter((i) => top[i]);
      const [, what, where] = /^(.*): (.*)\.$/.exec(text)!;
      const front = /^turn until the front (?!and)(.*)$/.exec(where)?.[1];
      if (front === undefined && where.startsWith('turn until the front and right')) return yellow(0) === '.Y.' && yellow(1) === '.Y.';
      if (front) {
        return yellow(0) === { 'is blank': '...', 'shows one, on the right': '..Y', 'shows one, on the left': 'Y..', 'shows only the middle': '.Y.', 'shows two, on the right': '.YY', 'shows two, on the left': 'YY.', 'shows a bar': 'YYY' }[front];
      }
      if (where === 'turn them to face you') return yellow(0) === 'Y.Y';
      const corner = /to the ((?:front|back)-(?:left|right))$/.exec(where)?.[1];
      if (corner) {
        const i = CORNERS[corner];
        return top[i] && (/^Square|its square/.test(text) ? top[i < 3 ? 1 : 7] && top[i % 3 ? 5 : 3] : corners.length === 1);
      }
      const edges = /to the (front|back) and (left|right|back)$/.exec(where);
      if (edges) return top[EDGES[edges[1]]] === (what === 'All but two edges' ? false : true) && top[EDGES[edges[2]]] === (what !== 'All but two edges');
      if (what === 'Line') return where === 'turn it left to right' ? top[3] && top[5] : top[1] && top[7];
      const side = TO.findIndex((to) => where.endsWith(to));
      if (what === 'T') return top[[7, 5, 1, 3][side]] && ON[side].every((i) => !top[i]);
      return ON[side].every((i) => top[i]) && corners.length === 2;
    };
    for (const { c, top, ready, now } of all) {
      const text = lineUp(c, now, top);
      const same = (a: string, b: string) => [...TOP, ...SIDES.flat()].every((i) => (a[i] === 'D') === (b[i] === 'D'));
      const right = [0, 1, 2, 3].filter((by) => fits(text, turned(now, by)));
      if (c.id === 'OLL 20') continue;
      expect([c.id, text, right.includes(top), right.every((by) => same(turned(now, by), ready))]).toEqual([c.id, text, true, true]);
    }
    const lines = new Map(all.map(({ c, now, top }) => [c.name, lineUp(c, now, top)]));
    expect(['Sune', 'Antisune', 'Headlights', 'T corners', 'Bowtie', 'Pi', 'H corners'].map((name) => lines.get(name))).toEqual([
      'One corner: turn it to the front-left.', 'One corner: turn it to the back-right.', 'Headlights: turn them to face you.', 'Two corners: turn them to the right.',
      'Two corners, across: turn until the front shows one, on the right.', 'No corners: turn until the front shows one, on the right.', 'No corners: turn until the front is blank.',
    ]);
    expect([edgeLook('line').lineUp, edgeLook('L').lineUp]).toEqual(['Line: turn it left to right.', 'L: turn it to the front and right.']);
  });

  it('goes by the algorithm they use, and says nothing if the top is right', () => {
    for (const c of [...OLL, ...PLL]) for (const top of [0, 1, 2, 3] as const) {
      const now = turned(readyState(c), top);
      for (const choice of algorithms(c, undefined, now)) {
        const by = Math.max(0, ['', 'U', 'U2', "U'"].indexOf(choice.chunks[0].text)) as 0 | 1 | 2 | 3;
        const text = lineUp(c, now, by);
        expect([choice.text, text === '']).toEqual([choice.text, !by]);
        const end = applyTurns(now, formatTurns(algTurns(choice.text, SOLVING_HOLD)));
        expect(f2lSolved(end) && oriented(end)).toBe(true);
        if (by && c.step === 'pll') expect(text).toMatch({ 1: /left\.$|once\.$/, 2: /twice\.$|once\.$/, 3: /right\.$|once\.$/ }[by]);
      }
    }
    expect(lineUp(PLL[0], SOLVED, 0)).toBe('');
  });
});
