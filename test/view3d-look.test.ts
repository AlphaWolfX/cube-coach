import { describe, expect, it } from 'vitest';
import { HOLDS, SOLVING_HOLD, algTurns, cubeFace } from '../src/cube/hold';
import { FACELETS, FACES, NORMALS, SOLVED, type Vec, applyTurn, applyTurns, formatTurns, invertTurns } from '../src/cube/state';
import {
  DISTANCE, FIELD, REACH, USUAL_LOOK, arrowBand, clearerSide, facing, fromBehind, holdTurn, lookTurn, nearestHold, peekLook, placedStickers, readable,
  rearSize,
} from '../src/view3d/look';
import { pieceIndex, posesOf, stickersOf } from '../src/view3d/pieces';
import { DEGREE, multiply, rotate } from '../src/view3d/quat';

const dot = (a: Vec, b: Vec) => a.reduce((sum, v, k) => sum + v * b[k], 0);
const placed = (state: string, names: readonly string[] | null) => {
  const poses = posesOf(state);
  const wanted = names?.map(pieceIndex);
  return placedStickers(stickersOf(poses), poses, ({ piece }) => !wanted || wanted.includes(piece));
};
/** The state this algorithm solves, held yellow up and green in front. */
const before = (alg: string) => applyTurns(SOLVED, invertTurns(formatTurns(algTurns(alg, SOLVING_HOLD))));

describe('what can be seen', () => {
  it('puts the right sides up and in front, for all 24 holds', () => {
    for (const hold of HOLDS) {
      const turn = holdTurn(hold);
      expect(dot(rotate(turn, NORMALS[hold.up]), [0, 1, 0])).toBeCloseTo(1);
      expect(dot(rotate(turn, NORMALS[hold.front]), [0, 0, 1])).toBeCloseTo(1);
      expect(dot(rotate(turn, NORMALS[cubeFace(hold, 'R')]), [1, 0, 0])).toBeCloseTo(1);
      expect(nearestHold(turn)).toEqual(hold);
    }
  });

  it('shows 27 stickers, and exactly the other 27 from behind', () => {
    const all = placed(applyTurns(SOLVED, "R U F' L2 D B"), null);
    const seen = (look = USUAL_LOOK) => new Set(all.filter(({ sticker, at }) => facing(sticker, at, multiply(lookTurn(look), holdTurn(SOLVING_HOLD))) > 0));
    const front = seen();
    const back = seen(fromBehind(USUAL_LOOK));
    expect(front.size).toBe(27);
    expect(back.size).toBe(27);
    expect([...front].some((sticker) => back.has(sticker))).toBe(false);
  });

  it('fits the picture at any tilt', () => {
    expect(REACH).toBeLessThan(1);
    // The furthest any point of the cube gets from the middle, seen in perspective.
    const corner = Math.hypot(1.4945, 1.4945, 1.4945);
    let widest = 0;
    for (let a = 0; a < 360; a++) {
      const z = corner * Math.sin(a * DEGREE);
      widest = Math.max(widest, (corner * Math.cos(a * DEGREE)) / (DISTANCE - z) / Math.tan(15 * DEGREE));
    }
    expect(widest).toBeCloseTo(REACH, 3);
  });
});

describe('the small view from behind', () => {
  const HALF = 1.4945;
  const CORNERS = [-HALF, HALF].flatMap((x) => [-HALF, HALF].flatMap((y) => [-HALF, HALF].map((z): Vec => [x, y, z])));
  /** The cube's corners in a picture of this size, from its top left. */
  const corners = (look: typeof USUAL_LOOK, width: number, height: number) => CORNERS.map((corner) => {
    const [x, y, z] = rotate(multiply(lookTurn(look), holdTurn(SOLVING_HOLD)), corner);
    const scale = Math.min(width, height) / 2 / Math.tan((FIELD / 2) * DEGREE) / (DISTANCE - z);
    return [width / 2 + x * scale, height / 2 - y * scale];
  });

  it('does not touch the cube, in a square, a tall or a wide picture', () => {
    for (const [width, height] of [[400, 400], [402, 437], [400, 520], [400, 800], [500, 400]]) {
      for (const turn of [30, -30]) {
        const look = { ...USUAL_LOOK, turn };
        const size = rearSize(width, height);
        expect(size).toBeGreaterThan(Math.min(width, height) / 5);
        const big = corners(look, width, height);
        const small = corners(fromBehind(look), size, size).map(([x, y]) => [width - size + x, y]);
        // Two outlines are apart if a straight line fits between them.
        const gap = Math.max(...Array.from({ length: 360 }, (_, a) => {
          const along = ([x, y]: number[]) => x * Math.cos(a * DEGREE) + y * Math.sin(a * DEGREE);
          return Math.min(...small.map(along)) - Math.max(...big.map(along));
        }));
        expect(gap, `${width} x ${height}, ${turn}`).toBeGreaterThan(2);
      }
    }
  });
});

describe('the arrow', () => {
  it('runs the way a sticker really goes, over two sides that can be seen', () => {
    // 54 different letters, so each sticker can be followed.
    const letters = Array.from({ length: 54 }, (_, i) => String.fromCharCode(200 + i)).join('');
    const at = (position: readonly number[], normal: readonly number[]) =>
      FACELETS.findIndex((f) => f.position.every((v, k) => v === position[k]) && f.normal.every((v, k) => v === normal[k]));
    for (const hold of HOLDS) {
      for (const turn of [-30, 30]) {
        const toCamera = multiply(lookTurn({ turn, height: 24 }), holdTurn(hold));
        for (const face of FACES) {
          for (const quarters of [1, 2, 3] as const) {
            const { axis, from, to, half } = arrowBand({ face, quarters }, toCamera);
            const middle = (side: Vec) => at(axis.map((v, k) => v + side[k]), side);
            const after = applyTurn(letters, { face, quarters });
            expect(half).toBe(quarters === 2);
            if (!half) expect(after[middle(to)]).toBe(letters[middle(from)]);
            for (const side of [from, to]) expect(rotate(toCamera, side)[2]).toBeGreaterThan(0.2);
          }
        }
      }
    }
  });

  it('stays put when the cube wobbles', () => {
    // Held almost corner on, where two edges are equally near.
    const at = (turn: number) => multiply(lookTurn({ turn, height: 24 }), holdTurn(SOLVING_HOLD));
    let band = arrowBand({ face: 'U', quarters: 1 }, at(1));
    const first = band;
    for (let i = 0; i < 20; i++) band = arrowBand({ face: 'U', quarters: 1 }, at(i % 2 ? 2 : -2), band);
    expect(band).toEqual(first);
    expect(arrowBand({ face: 'U', quarters: 1 }, at(-40), band)).not.toEqual(first);
  });
});

describe('choosing where to look from', () => {
  const hold = holdTurn(SOLVING_HOLD);
  const seen = (state: string, names: string[], look = USUAL_LOOK) => readable(placed(state, names), multiply(lookTurn(look), hold)).length;
  const left = { ...USUAL_LOOK, turn: -USUAL_LOOK.turn };

  it('takes the side that shows more', () => {
    // A front pair is clear from the right; so is a back pair, with one sticker more than from the left.
    const front = before("U R U' R'");
    expect(clearerSide(placed(front, ['UFL', 'FL']), hold)).toEqual(USUAL_LOOK);
    const back = before("R' U' R");
    expect(seen(back, ['UBL', 'BL'])).toBeGreaterThan(seen(back, ['UBL', 'BL'], left));
    expect(clearerSide(placed(back, ['UBL', 'BL']), hold)).toEqual(USUAL_LOOK);
  });

  it('finds a view of any two pieces, if one of its views has them both', () => {
    let state = SOLVED;
    for (const turn of ['R', "U'", 'F2', 'L', "D'", 'B', 'R2', "F'", 'U']) {
      state = applyTurns(state, turn);
      for (const names of [['UB'], ['UB', 'UR'], ['UFL', 'FL'], ['DLB', 'BL'], ['UBL', 'DF']]) {
        const pieces = new Set(names.map(pieceIndex));
        const showsAll = (look = USUAL_LOOK) => new Set(readable(placed(state, names), multiply(lookTurn(look), hold)).map((p) => p.sticker.piece)).size === pieces.size;
        const views = [0, 90, 180, 270].flatMap((by) => [24, -24].map((height) => ({ turn: 30 + by, height })));
        const look = peekLook(placed(state, names), hold, USUAL_LOOK);
        const fullest = Math.max(...views.map((view) => seen(state, names, view)));
        expect(seen(state, names, look)).toBe(fullest);
        if (names.length === 1) expect(showsAll(look)).toBe(true);
      }
    }
  });

  it('knows a flipped edge at the back bottom is hidden from both sides', () => {
    const state = applyTurns(SOLVED, "U R U' B");
    expect(seen(state, ['UB'])).toBe(0);
    expect(seen(state, ['UB'], left)).toBe(0);
    expect(seen(state, ['UB'], peekLook(placed(state, ['UB']), hold, USUAL_LOOK))).toBe(2);
  });
});
