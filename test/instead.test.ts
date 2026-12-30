import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurns, parseTurns } from '../src/cube/state';
import { SLOTS, crossDone, reviewPair, waysToSolve } from '../src/f2l';
import { INSERTS } from '../src/f2l/search';
import { insteadOf } from '../src/f2l/instead';
import { isHome, readSpots, turnCode, turnOf } from '../src/f2l/pieces';
import { stripOf } from '../src/app/solving';
import { ScrambleGuide } from '../src/scramble/guide';
import { seeded } from '../src/review/synthetic';

/** Pairs that begin with an idea that seemed good, and then go on well. */
function detours(count: number) {
  return Array.from({ length: count }, (_, i) => seeded(i + 1)).flatMap((random) => {
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    let start = SOLVED;
    for (let i = 0; i < 7; i++) start = applyTurns(pick(INSERTS).turns.map(turnOf).reduce(applyTurn, start), pick(['D', "D'", 'D2']));
    return SLOTS.flatMap((slot, s) => {
      const spots = readSpots(start);
      if (isHome(spots, s)) return [];
      const first = formatTurns(pick(INSERTS.filter((insert) => !isHome(spots, insert.slot))).turns.map(turnOf));
      const middle = applyTurns(start, first);
      const [way] = crossDone(middle) ? waysToSolve(middle, slot, SOLVING_HOLD) : [];
      if (!way) return [];
      const turns = formatTurns(parseTurns(`${first} ${way.turns}`).flatMap((turn) => (turn.quarters === 2 ? [{ ...turn, quarters: 1 }, { ...turn, quarters: 1 }] as const : [turn])));
      const review = reviewPair({ start, turns, times: parseTurns(turns).map((_, i) => 500 + 400 * i), from: 0, hold: SOLVING_HOLD });
      return review?.slot === slot ? [{ review, best: waysToSolve(start, slot, SOLVING_HOLD)[0] }] : [];
    });
  });
}

describe('what to try instead', () => {
  const all = detours(40);

  it('contrasts what they did with something shorter', () => {
    const said = all.filter(({ review }) => review.instead);
    expect(said.length).toBeGreaterThan(30);
    for (const { review, best } of said) {
      expect(review.instead).toMatch(/^(Instead of \w+ing .+, .+|Open \w+ instead of \w+: .+)\.$/);
      expect(review.instead).not.toMatch(/undefined|null|\.\.|instead of hiding the (corner|edge)[^,]*, hide the \1/i);
      expect(review.turns - (review.better ?? best).count).toBeGreaterThanOrEqual(2);
      expect(review.instead!.split(' ').length, review.instead!).toBeLessThanOrEqual(32);
    }
  });

  it('says nothing when their way was as short', () => {
    for (const { review, best } of all) if (review.turns - best.count < 2 && !review.better) expect(review.instead).toBeNull();
  });
});

it('sees that a half turn closes a side and opens it again', () => {
  // The edge comes out, and the turn that closes that is already the next opening.
  let joined = 0;
  for (const corner of INSERTS) for (const edge of INSERTS) for (const top of ['', 'D', "D'", 'D2']) {
    const start = applyTurns(edge.turns.map(turnOf).reduce(applyTurn, applyTurns(corner.turns.map(turnOf).reduce(applyTurn, SOLVED), top)), top);
    if (!crossDone(start)) continue;
    for (const way of SLOTS.flatMap((slot) => (isHome(readSpots(start), SLOTS.indexOf(slot)) ? [] : waysToSolve(start, slot, SOLVING_HOLD)))) {
      const turns = parseTurns(way.turns);
      const states = turns.reduce((all, turn) => [...all, applyTurn(all.at(-1)!, turn)], [start]);
      if (!turns.some((turn, i) => turn.quarters === 2 && turn.face !== 'D' && !crossDone(states[i]) && !crossDone(states[i + 1]))) continue;
      joined++;
      const quarters = turns.flatMap((turn) => (turn.quarters === 2 ? [{ ...turn, quarters: 1 }, { ...turn, quarters: 1 }] as const : [turn]));
      const codes = quarters.map(turnCode);
      // The same turns are the same idea.
      expect(insteadOf(start, codes, way)).toBeNull();
      expect(way.steps.map((step) => step.lines.length)).toEqual(way.steps.map((step) => parseTurns(step.turns).length));
    }
  }
  expect(joined).toBeGreaterThan(20);
});

describe('a double turn that is half done', () => {
  it('stays as it was written, until both halves are done', () => {
    const guide = new ScrambleGuide("R2 U'");
    expect(stripOf(guide)[0]).toEqual({ id: 0, text: 'R2', wrong: false });
    guide.follow({ face: 'R', quarters: 1 });
    expect(stripOf(guide)[0]).toEqual({ id: 0, text: 'R', whole: 'R2', wrong: false });
    guide.follow({ face: 'R', quarters: 1 });
    expect(stripOf(guide)[0]).toEqual({ id: 1, text: "U'", wrong: false });
  });

  it('is told apart from one that a mistake made shorter', () => {
    const guide = new ScrambleGuide("U' R2");
    guide.follow({ face: 'U', quarters: 1 });
    for (const { whole } of stripOf(guide)) expect(whole).toBeUndefined();
  });
});
