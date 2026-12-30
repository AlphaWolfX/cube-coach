import { describe, expect, it } from 'vitest';
import { InspectionCalls, ScrambleCalls } from '../src/cues/calls';
import { FACES, type Face, SOLVED, type Turn, applyTurn, formatTurn, parseTurns } from '../src/cube/state';
import { ScrambleGuide } from '../src/scramble/guide';
import { INSPECTION_MS } from '../src/solve/flow';

/** Follows a scramble with these turns and lists what is heard after each. */
function hear(scramble: string, turns: string) {
  const guide = new ScrambleGuide(scramble);
  const calls = new ScrambleCalls();
  calls.next(guide);
  return parseTurns(turns).map((turn) => {
    guide.follow(turn);
    return calls.next(guide);
  });
}

describe('following a scramble', () => {
  it('hears a half turn once it’s complete, either way round', () => {
    expect(hear('R2 U F', 'R R U F')).toEqual([null, 'turn-right', 'turn-right', 'scrambled']);
    expect(hear('R2 U F', "R' R'")).toEqual([null, 'turn-right']);
  });

  it('notices U’ when U was due, which leaves the guide nothing to undo', () => {
    expect(hear("R U F2 L'", "R U' U U")).toEqual(['turn-right', 'turn-wrong', null, 'turn-right']);
  });

  it('complains once, then waits until it’s put right', () => {
    expect(hear("R U F2 L'", "R D L L' D' U")).toEqual(['turn-right', 'turn-wrong', null, null, null, 'turn-right']);
  });

  it('takes opposite sides in either order', () => {
    expect(hear('U D R', 'D U R')).toEqual(['turn-right', 'turn-right', 'scrambled']);
  });

  it('stays quiet when a new way is worked out, or nothing has changed', () => {
    const calls = new ScrambleCalls();
    const guide = new ScrambleGuide('R U');
    expect([calls.next(guide), calls.next(guide), calls.next(new ScrambleGuide('F')), calls.next(new ScrambleGuide(''))])
      .toEqual([null, null, null, null]);
  });

  it('agrees with the cube however someone turns', () => {
    let seed = 11;
    const random = (n: number) => { seed = (seed * 16_807) % 2_147_483_647; return seed % n; };
    const axis = (face: Face) => ({ U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 })[face];
    const quarter = (): Turn => ({ face: FACES[random(6)], quarters: random(2) ? 1 : 3 });
    for (let run = 0; run < 400; run++) {
      const steps: Turn[] = [];
      while (steps.length < 6) {
        const turn: Turn = { face: FACES[random(6)], quarters: (1 + random(3)) as Turn['quarters'] };
        // As in real scrambles: never the same side twice running, nor one axis three times running.
        const [before, last] = [steps[steps.length - 2], steps[steps.length - 1]];
        if (turn.face !== last?.face && !(before && [before, last].every(({ face }) => axis(face) === axis(turn.face)))) steps.push(turn);
      }
      const target = steps.reduce(applyTurn, SOLVED);
      const guide = new ScrambleGuide(steps.map(formatTurn).join(' '));
      const calls = new ScrambleCalls();
      calls.next(guide);
      let state = SOLVED;
      let done = false;
      let wrong = false;
      for (let i = 0; i < 60 && !done; i++) {
        // Mostly the turn that was asked for, sometimes any other.
        const due = guide.todo[0];
        const turn: Turn = random(4) ? { face: due.face, quarters: due.quarters === 3 ? 3 : 1 } : quarter();
        const helps = turn.face === due.face && (due.quarters === 2 || turn.quarters === due.quarters);
        state = applyTurn(state, turn);
        guide.follow(turn);
        const heard = calls.next(guide);
        done = state === target;
        expect(heard === 'scrambled').toBe(done);
        // Doing what's asked is never called wrong, and wrong is never said twice before it's put right.
        if (helps) expect(heard).not.toBe('turn-wrong');
        if (heard === 'turn-wrong') expect(wrong).toBe(false);
        wrong = calls.astray;
      }
      expect(done).toBe(true);
    }
  });
});

describe('inspection', () => {
  const calls = (spent: (number | null)[]) => {
    const countdown = new InspectionCalls();
    return spent.map((ms) => countdown.next(ms === null ? null : INSPECTION_MS - ms));
  };

  it('is called once at 8 and once at 12 seconds', () => {
    const frames = Array.from({ length: 1_000 }, (_, i) => i * 16.7);
    const heard = calls(frames).flatMap((call, i) => (call ? [[call, Math.round(frames[i] / 100) / 10]] : []));
    expect(heard).toEqual([['inspection-8', 8], ['inspection-12', 12]]);
  });

  it('is never called late, or without a countdown', () => {
    expect(calls([7_000, 9_500, 11_900, 14_000])).toEqual([null, null, null, null]);
    expect(calls([null, 8_100, null, 12_010])).toEqual([null, null, null, null]);
    expect(calls([7_900, null, 0, 8_050])).toEqual([null, null, null, 'inspection-8']);
  });
});
