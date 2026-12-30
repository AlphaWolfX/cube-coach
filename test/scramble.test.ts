import { describe, expect, it } from 'vitest';
import { SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, fromPieces, parseTurn, toPieces } from '../src/cube/state';
import { pathBetween, randomScramble, randomState, solveState } from '../src/scramble/generate';
import { ScrambleGuide } from '../src/scramble/guide';

describe('scrambles', () => {
  // Finding a path takes about a second on a busy machine, so the fifteen cubes are split over three tests.
  it.each([1, 2, 3])('are always reachable, and lead to the state they were made for (%i of 3)', () => {
    for (let i = 0; i < 5; i++) {
      const state = randomState();
      expect(fromPieces(toPieces(state))).toBe(state);
      expect(applyTurns(state, solveState(state))).toBe(SOLVED);
      expect(applyTurns(SOLVED, pathBetween(SOLVED, state))).toBe(state);
    }
  }, 30_000);

  it('can start from an unsolved cube', () => {
    const from = randomState();
    const to = randomState();
    expect(applyTurns(from, pathBetween(from, to))).toBe(to);
    expect(pathBetween(from, from)).toBe('');
  }, 30_000);

  it('are 22 turns at most and different each time', () => {
    const scrambles = Array.from({ length: 8 }, randomScramble);
    expect(new Set(scrambles).size).toBe(8);
    for (const scramble of scrambles) expect(scramble.split(' ').length).toBeLessThanOrEqual(22);
  }, 30_000);
});

describe('the scramble guide', () => {
  it('is done as soon as the cube is right, even after going the wrong way round', () => {
    const guide = new ScrambleGuide('F B2');
    const wrongWay = { face: 'F', quarters: 3 } as const;
    guide.follow(wrongWay);
    expect(guide.wrong).toBe(1);
    guide.follow(wrongWay);
    // One more the same way is now shorter than three back.
    expect(guide.todo.map(formatTurn)).toEqual(["F'", 'B2']);
    expect(guide.wrong).toBe(0);
    guide.follow(wrongWay);
    expect(guide.todo.map(formatTurn)).toEqual(['B2']);
  });

  const follow = (guide: ScrambleGuide, turns: string) => turns.split(' ').forEach((turn) => guide.follow(parseTurn(turn)));
  const todo = (guide: ScrambleGuide) => formatTurns(guide.todo);

  it('follows a scramble, with half turns done either way', () => {
    const guide = new ScrambleGuide("R U2 F' D2");
    follow(guide, "R U U F' D' D'");
    expect(guide.done).toBe(true);
  });

  it('shows how to undo wrong turns, then carries on', () => {
    const guide = new ScrambleGuide('R U');
    follow(guide, "F L'");
    expect(todo(guide)).toBe("L F' R U");
    expect(guide.wrong).toBe(2);
    follow(guide, "L F' R");
    expect(todo(guide)).toBe('U');
    expect(guide.wrong).toBe(0);
  });

  it('counts the right side turned the wrong way as a mistake', () => {
    const guide = new ScrambleGuide('U R');
    follow(guide, "U'");
    expect(todo(guide)).toBe('U U R');
    expect(guide.wrong).toBe(1);
    follow(guide, 'U U');
    expect(todo(guide)).toBe('R');

    const back = new ScrambleGuide("U' R");
    follow(back, 'U');
    expect(todo(back)).toBe("U' U' R");
    expect(back.expects(parseTurn("U'"))).toBe(true);
    expect(back.expects(parseTurn('U'))).toBe(false);
  });

  it('notices a half turn being taken back', () => {
    const guide = new ScrambleGuide('B2 R');
    follow(guide, 'B');
    expect(todo(guide)).toBe('B R');
    follow(guide, "B'");
    expect(guide.wrong).toBe(1);
    expect(todo(guide)).toBe('B B R');
    follow(guide, 'B B');
    expect(todo(guide)).toBe('R');
  });

  it('accepts opposite sides in either order', () => {
    const guide = new ScrambleGuide("U D' R");
    follow(guide, "D' U R");
    expect(guide.done).toBe(true);
  });

  it('always leads to the scrambled cube, whatever is turned', () => {
    const scramble = "R U2 F' L D2 B' U L2 F R'";
    const target = applyTurns(SOLVED, scramble);
    const names = [...'URFDLB'].flatMap((face) => [face, `${face}'`]);
    let state = SOLVED;
    const guide = new ScrambleGuide(scramble);
    for (let i = 0; i < 300; i++) {
      const turn = parseTurn(names[(i * 7 + (i % 5) * 3 + (i >> 3)) % names.length]);
      state = applyTurn(state, turn);
      guide.follow(turn);
      expect(applyTurns(state, todo(guide))).toBe(target);
      if (guide.done) break;
    }
  });
});
