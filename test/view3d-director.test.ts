import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planFor } from '../src/app/walks';
import { HOLDS, WHITE_UP, SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { FACES, NORMALS, SOLVED, applyTurn, applyTurns, formatTurn, parseTurn } from '../src/cube/state';
import { Director, type Highlight } from '../src/view3d/director';
import { flatDrawing } from '../src/view3d/flat';
import { ARROW_COLOURS } from '../src/view3d/painter';
import { axisVector } from '../src/view3d/motion';
import { holdTurn, placedStickers, readable } from '../src/view3d/look';
import type { Picture } from '../src/view3d/painter';
import { PIECES, pieceIndex, stickersOf } from '../src/view3d/pieces';
import { DEGREE, STILL, angleBetween, around, multiply, rotate } from '../src/view3d/quat';
import { Sharpness } from '../src/view3d/sharpness';
import { pictureOf } from '../src/view3d/stills';

/** Runs the way the page does: draws only when asked to, and counts it. */
function play(director: Director, from: number, to: number, each?: (picture: Picture, now: number) => void) {
  let drawn = 0;
  for (let now = from; now <= to;) {
    const picture = director.picture(now);
    drawn++;
    each?.(picture, now);
    if (director.wakeIn === null) break;
    now += Math.max(16, director.wakeIn);
  }
  return drawn;
}

describe('drawing only when needed', () => {
  it('stops within 250 ms of the last turn', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    director.turn(parseTurn('R'), 0);
    const drawn = play(director, 0, 5_000);
    expect(drawn).toBeLessThan(250 / 16);
    expect(director.wakeIn).toBeNull();
  });

  it('sees that repeated commands change nothing', () => {
    const director = new Director();
    expect(director.show(SOLVED)).toBe(false);
    expect(director.highlight(null, 0)).toBe(false);
    expect(director.highlight({ pieces: ['UB'] }, 0)).toBe(true);
    expect(director.highlight({ pieces: ['UB'] }, 5)).toBe(false);
    expect(director.showNext(parseTurn('R'), 0)).toBe(true);
    expect(director.showNext(parseTurn('R'), 9)).toBe(false);
    expect(director.setRearView(false)).toBe(false);
  });

  it('sleeps through a tap and a hold it already has', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    expect(director.release(0)).toBe(false);
    expect(director.setHold(SOLVING_HOLD)).toBe(false);
    expect(play(director, 0, 1_000)).toBe(1);
    expect(director.setHold(WHITE_UP)).toBe(true);
    expect(director.setHold(WHITE_UP)).toBe(false);
  });
});

describe('the next turn', () => {
  const leans = (director: Director) => {
    let count = 0;
    let leaning = false;
    let most = 0;
    const drawn = play(director, 0, 60_000, ({ turning, arrow }) => {
      const angle = Math.max(...turning.angles.map(Math.abs));
      most = Math.max(most, angle);
      if (angle > 0.1 && !leaning) count++;
      leaning = angle > 0.1;
      expect(arrow).not.toBeNull();
    });
    return { count, most, drawn };
  };

  it('nudges the layer four times and rests, with the arrow still there', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    director.showNext(parseTurn('D'), 0);
    const { count, most, drawn } = leans(director);
    expect(count).toBe(4);
    expect((most * 180) / Math.PI).toBeCloseTo(12, 0);
    // Less than half of the six seconds is spent drawing.
    expect(drawn).toBeLessThan(6_400 / 16 / 2 + 10);
    expect(director.wakeIn).toBeNull();
    expect(director.state).toBe(SOLVED);
  });

  it('leans the way the turn goes', () => {
    for (const text of ['R', "R'", 'L', "D'", 'B2']) {
      const nudge = new Director();
      const turn = new Director();
      nudge.showNext(parseTurn(text), 0);
      turn.turn(parseTurn(text), 0);
      const sign = (director: Director, now: number) => { director.picture(0); return director.picture(now).turning.angles.map((v) => Math.sign(Math.round(v * 1e6))); };
      expect(sign(nudge, 350 + 380)).toEqual(sign(turn, 40));
    }
  });

  it('never moves with another turn: it waits until that has finished', () => {
    for (const made of FACES) {
      for (const face of FACES) {
        const director = new Director({ hold: SOLVING_HOLD });
        director.picture(0);
        director.turn({ face: made, quarters: 1 }, 0);
        director.showNext({ face, quarters: 1 }, 2);
        let shown = 0;
        play(director, 1, 300, ({ arrow, turning }, now) => {
          if (!arrow) return;
          shown ||= now;
          expect(Math.max(...turning.angles.map(Math.abs)), `${made} then ${face}`).toBe(0);
          expect(arrow.lean).toEqual(STILL);
        });
        expect(shown).toBeGreaterThan(0);
        expect(shown).toBeLessThan(150);
      }
    }
  });

  it('leans with its own layer only', () => {
    const director = new Director();
    director.showNext(parseTurn('R'), 0);
    director.setTurn('R', 0.5, 0);
    expect(angleBetween(director.picture(0).arrow!.lean, STILL)).toBeCloseTo(Math.PI / 4);
    for (const face of ['L', 'U'] as const) {
      director.setTurn(face, 0.5, 0);
      director.setTurn('R', 0, 0);
      director.setTurn(face, 0.5, 0);
      expect(director.picture(0).arrow!.lean, face).toEqual(STILL);
    }
  });

  it('nudges the middle layer with the rest of the cube, while both sides stay where they are', () => {
    for (const [text, sides] of [['M', "R L'"], ["M'", "R' L"], ['E', "U D'"], ['S', "F' B"]] as const) {
      const { middle, turns } = readAlg(text, WHITE_UP)[0];
      expect(turns.map(formatTurn).join(' ')).toBe(sides);
      const [nudge, turn] = [new Director(), new Director()];
      nudge.showNext({ ...middle!, middle: true }, 0);
      for (const one of turns) turn.turn(one, 0);
      const { toCamera: before, arrow } = nudge.picture(0);
      expect(arrow!.band.middle).toBe(true);
      turn.picture(0);
      const [leaning, made] = [nudge.picture(350 + 380), turn.picture(40)];
      const signs = ({ turning: { angles } }: Picture) => angles.map((angle) => Math.sign(Math.round(angle * 1e6)));
      expect(leaning.turning.axis).toBe(made.turning.axis);
      expect(signs(leaning), text).toEqual(signs(made));
      for (const angle of leaning.turning.angles) {
        expect(angleBetween(multiply(leaning.toCamera, around(axisVector(leaning.turning.axis), angle)), before)).toBeCloseTo(0);
      }
      expect(angleBetween(leaning.toCamera, before)).toBeGreaterThan(0.05);
      expect(leaning.arrow!.lean).toEqual(STILL);
    }
  });

  it('is white, violet for a prime and red only for undoing a mistake', () => {
    const colour = (text: string, wrong = false) => {
      const director = new Director();
      director.showNext(parseTurn(text), 0, wrong);
      return director.picture(0).arrow!.colour;
    };
    expect(['R', 'R2', "R'"].map((text) => colour(text))).toEqual(['regular', 'regular', 'prime']);
    expect(["R'", 'R'].map((text) => colour(text, true))).toEqual(['wrong', 'wrong']);
    // The page writes the turn in the same colour.
    expect(readFileSync('src/ui/tokens.css', 'utf8')).toContain(`--prime: ${ARROW_COLOURS.prime};`);
  });

  it('goes when a real turn is made, and never nudges in calm mode', () => {
    const director = new Director({ calm: true });
    director.showNext(parseTurn('R'), 0);
    expect(play(director, 0, 9_000)).toBe(1);
    director.turn(parseTurn('U'), 0);
    expect(director.picture(10).arrow).toBeNull();
  });
});

describe('highlighting', () => {
  const lit = (picture: Picture) => stickersOf(picture.pieces).filter(({ piece, axis }) => picture.lit[piece * 3 + axis] === 1);

  it('follows pieces as they move', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    director.show(applyTurns(SOLVED, "B' R D"));
    director.highlight({ pieces: ['BU', 'ur'] }, 0);
    let picture = director.picture(1_000);
    const names = new Set([pieceIndex('UB'), pieceIndex('UR')]);
    expect(lit(picture).map(({ colour }) => colour).sort().join('')).toBe('BRUU');
    director.turn(parseTurn("D'"), 1_000);
    director.turn(parseTurn("R'"), 1_100);
    picture = director.picture(2_000);
    expect(new Set(lit(picture).map(({ piece }) => piece))).toEqual(names);
    expect(picture.focus).toBe(1);
  });

  it('can light one colour only', () => {
    const picture = pictureOf({ state: applyTurns(SOLVED, "R U F' L2"), highlight: { colour: 'D' } });
    expect(lit(picture).map(({ colour }) => colour).join('')).toBe('D'.repeat(9));
  });

  it('lights single stickers over a quiet yellow, and nothing else', () => {
    const quiet = ['D', 'DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'];
    const stickers = [{ piece: 'FD', side: 'F' }, { piece: 'DLF', side: 'L' }] as const;
    const picture = pictureOf({ state: applyTurns(SOLVED, "R U F' L2"), highlight: { pieces: [], colour: 'D', quiet, stickers } });
    expect(lit(picture).map(({ piece, colour }) => [PIECES[piece].name, colour]).sort()).toEqual([[PIECES[pieceIndex('DF')].name, 'F'], [PIECES[pieceIndex('DLF')].name, 'L']].sort());
    const rest = stickersOf(picture.pieces).filter(({ piece, axis }) => picture.lit[piece * 3 + axis] > 0 && picture.lit[piece * 3 + axis] < 1);
    expect(rest.map(({ colour }) => colour).join('')).toBe('D'.repeat(9));
  });

  it('goes to the side where single stickers show, and never for the ones on top', () => {
    const turnOf = (highlight: Highlight) => {
      const director = new Director({ hold: SOLVING_HOLD });
      director.picture(0);
      director.highlight(highlight, 0);
      // All there is to see is in colour, so nobody has to look behind the cube.
      expect(director.bringIntoView([], 0)).toBe(true);
      const { toCamera } = director.picture(5_000);
      const of = (colour: string) => readable(placedStickers(stickersOf(director.picture(5_000).pieces), director.picture(5_000).pieces, (sticker) => sticker.colour === colour), toCamera).length;
      return [of('R'), of('L')];
    };
    const base = { pieces: [], colour: 'D' } as const;
    // Red is on the left while yellow is up and green in front.
    expect(turnOf({ ...base, stickers: [{ piece: 'DR', side: 'R' }] })).toEqual([9, 0]);
    expect(turnOf({ ...base, stickers: [{ piece: 'DL', side: 'L' }] })).toEqual([0, 9]);
    expect(turnOf({ ...base, stickers: [{ piece: 'DRF', side: 'D' }] })).toEqual([0, 9]);
  });

  it('refuses a piece that does not exist', () => {
    expect(() => new Director().highlight({ pieces: ['UD'] }, 0)).toThrow('UD');
  });
});

describe('where pieces go', () => {
  /** What's shown of a place, by the side each part is on now and its color: `U:U F:R` for white-red to the front of the white side. */
  const shown = (picture: Picture) => picture.ghosts.map(({ piece, axis, colour }) => {
    const { normal } = stickersOf(picture.pieces).find((sticker) => sticker.piece === piece && sticker.axis === axis)!;
    return `${FACES.find((face) => NORMALS[face].every((v, k) => Math.abs(v - normal[k]) < 1e-6))}:${colour}`;
  }).join(' ');
  const where = (picture: Picture) => new Set(picture.ghosts.map(({ piece }) => picture.pieces[piece].at.join()));
  const started = (state: string, goals: Highlight['goals'], calm = false) => {
    const director = new Director({ hold: SOLVING_HOLD, calm });
    director.show(state);
    director.highlight({ pieces: ['U'], goals }, 0);
    return director;
  };
  const UR = { piece: 'UR', place: 'UF' };

  it('fills both sides of the place in the colors that belong there, whatever is there now', () => {
    for (const state of [SOLVED, applyTurns(SOLVED, "R U F' L2 B")]) for (const place of ['UF', 'FU', 'RF', 'DB']) {
      const picture = started(state, [{ piece: 'UR', place }]).picture(1_000);
      expect(shown(picture)).toBe(`${place[0]}:U ${place[1]}:R`);
      expect(where(picture)).toEqual(new Set([PIECES[pieceIndex(place)].home.join()]));
      expect(picture.ghosts.every(({ strength }) => strength === 1)).toBe(true);
    }
  });

  it('shows a whole case as a picture first: an arrow for each piece on top, one with two heads where two trade places, and only then the turn', () => {
    const goals = [{ piece: 'DF', place: 'DR' }, { piece: 'DR', place: 'DF' }, { piece: 'DB', place: 'DL' }];
    const director = new Director({ hold: SOLVING_HOLD });
    director.show(SOLVED);
    director.highlight({ pieces: ['D'], goals, asPicture: true }, 0);
    director.showNext(parseTurn('R'), 0);
    const { arrow, paths } = director.picture(2_000);
    expect([arrow, paths.map(({ colour }) => colour), director.wakeIn]).toEqual([null, ['F', 'R', 'B'], expect.any(Number)]);
    // All of them lie on the yellow side.
    for (const { from, to } of paths) expect([from[1], to[1]]).toEqual([-1.5, -1.5]);
    // Each half of a trade begins well on its way. The others go from sticker to sticker.
    const length = ({ from, to }: typeof paths[number]) => Math.hypot(...from.map((v, k) => v - to[k]));
    expect(length(paths[0])).toBeLessThan(1.1);
    expect(length(paths[2])).toBeCloseTo(Math.SQRT2);
    const later = director.picture(6_000);
    expect([later.arrow !== null, director.picture(6_500).paths]).toEqual([true, []]);
    // After a turn nothing of it comes back.
    director.turn(parseTurn('R'), 7_000);
    director.showNext(parseTurn('F'), 7_000);
    director.picture(8_000);
    expect([director.picture(9_000).arrow !== null, director.picture(9_000).paths]).toEqual([true, []]);
  });

  it('goes along with a white turn if it’s a place on white, and stays over its center if not', () => {
    for (const [rides, after] of [['U', 'U:U L:B'], ['F', 'U:U F:B']] as const) {
      const director = started(SOLVED, [{ piece: 'UB', place: 'UF', rides }]);
      director.turn(parseTurn('U'), 1_000);
      expect(shown(director.picture(3_000))).toBe(after);
      director.turn(parseTurn('L'), 3_000);
      expect(shown(director.picture(5_000))).toBe(after);
      // Taken back, it's as it was.
      director.turn(parseTurn("L'"), 5_000);
      director.turn(parseTurn("U'"), 6_000);
      expect(shown(director.picture(9_000))).toBe('U:U F:B');
    }
  });

  it('fades in, goes back to where it’s told, and fades away', () => {
    const goals = [{ piece: 'UB', place: 'UF', rides: 'U' as const }];
    const director = started(SOLVED, goals);
    expect(director.picture(60).ghosts[0].strength).toBeLessThan(1);
    director.turn(parseTurn('U'), 1_000);
    director.picture(3_000);
    expect(director.highlight({ pieces: ['U'], goals }, 3_000)).toBe(true);
    expect(shown(director.picture(4_000))).toBe('U:U F:B');
    director.highlight({ pieces: ['U'] }, 4_000);
    director.picture(4_010);
    const { ghosts, paths } = director.picture(4_050);
    expect([ghosts[0].strength < 1, paths[0].strength < 1]).toEqual([true, true]);
    expect(director.picture(5_000)).toMatchObject({ ghosts: [], paths: [] });
  });

  it('shows the way there from wherever the piece is, but not while something turns or an arrow says how', () => {
    // White-red comes out to the front, its color there.
    const director = started(applyTurns(SOLVED, 'R'), [UR]);
    expect(director.picture(100).paths).toEqual([]);
    const [path] = director.picture(2_000).paths;
    expect([path.colour, path.reach, path.strength, director.wakeIn]).toEqual(['R', 1, 1, null]);
    // It starts on one of the piece's own stickers.
    const { at } = director.picture(2_000).pieces[pieceIndex('UR')];
    expect(Math.hypot(...path.from.map((v, k) => v - at[k]))).toBeCloseTo(0.5);

    director.turn(parseTurn('R'), 2_000);
    director.picture(2_040);
    expect(director.picture(2_600).paths.every(({ reach }) => reach < 1)).toBe(true);
    const after = director.picture(4_000);
    expect(Math.hypot(...after.paths[0].from.map((v, k) => v - after.pieces[pieceIndex('UR')].at[k]))).toBeCloseTo(0.5);
    expect(after.paths[0].to).toEqual(path.to);

    director.showNext(parseTurn('F'), 4_000);
    director.picture(4_010);
    expect(director.picture(4_400)).toMatchObject({ paths: [], arrow: { colour: 'regular' } });
    expect(shown(director.picture(4_400))).toBe('U:U F:R');
    director.showNext(null, 5_000);
    expect(director.picture(7_000).paths).toHaveLength(1);
  });

  it('grows, or for less movement is just there', () => {
    const at = applyTurns(SOLVED, 'R');
    expect(started(at, [UR]).picture(450).paths[0]).toMatchObject({ strength: 1 });
    expect(started(at, [UR]).picture(450).paths[0].reach).toBeLessThan(1);
    expect(started(at, [UR], true).picture(450).paths[0].reach).toBe(1);
  });

  it('shows the way of a place that white brings to a piece', () => {
    const director = started(applyTurns(SOLVED, 'R'), [{ ...UR, place: 'UL', rides: 'U', comesTo: 'UF' }]);
    const [{ from, to }] = director.picture(2_000).paths;
    expect([from, to].map((point) => FACES.find((face) => NORMALS[face].some((v, k) => v && point[k] === v * 1.5)))).toEqual(['L', 'F']);
    // Turned the wrong way, it has further to go. Then it's there.
    director.turn(parseTurn('U'), 2_000);
    expect(director.picture(4_000).paths[0].from[2]).toBe(-1.5);
    director.turn(parseTurn('U2'), 4_000);
    expect([shown(director.picture(7_000)), director.picture(7_000).paths]).toEqual(['U:U F:R', []]);
  });

  it('is right for every turn of a cross, also after wrong ones, and gone once the piece is there', () => {
    let seed = 5;
    const random = (most: number) => { seed = (seed * 48271) % 2147483647; return seed % most; };
    const any = () => ({ face: FACES[random(6)], quarters: (random(3) + 1) as 1 | 2 | 3 });
    let goals = 0;
    for (let i = 0; i < 60; i++) {
      let state = SOLVED;
      for (let n = 0; n < 20; n++) state = applyTurn(state, any());
      const plan = planFor('cross:5', state, state, SOLVING_HOLD, {});
      for (const { lit, turns: steps } of plan?.walk.ideas ?? []) {
        const [turn] = steps[0].turns;
        const director = started(state, lit.goals);
        director.highlight(lit, 0);
        const first = director.picture(2_000);
        // Every way ends on a side that's marked, or comes from one.
        for (const { from, to } of first.paths) {
          const marked = first.ghosts.map(({ piece, axis }) => {
            const { normal } = stickersOf(first.pieces).find((sticker) => sticker.piece === piece && sticker.axis === axis)!;
            return first.pieces[piece].at.map((v, k) => v + Math.round(normal[k]) / 2).join();
          });
          expect([from, to].some((point) => marked.includes(point.join()))).toBe(true);
        }
        const wrong = any();
        director.turn(wrong, 2_000);
        director.picture(3_000);
        director.turn({ ...wrong, quarters: (4 - wrong.quarters) as 1 | 2 | 3 }, 3_000);
        expect([shown(director.picture(5_000)), where(director.picture(5_000))]).toEqual([shown(first), where(first)]);
        director.turn(turn, 5_000);
        const after = director.picture(8_000);
        state = applyTurn(state, turn);
        expect(after.paths).toEqual([]);
        // Places that were brought to a piece are still there to see. The others have what they waited for.
        expect(after.ghosts).toHaveLength(2 * (lit.goals ?? []).filter(({ comesTo }) => comesTo).length);
        goals += lit.goals?.length ?? 0;
      }
    }
    expect(goals).toBeGreaterThan(300);
  });

  it('counts for the side it’s looked at from, and has to be seen as well', () => {
    const turnOf = (place: string) => {
      const director = started(SOLVED, [{ piece: 'UR', place }]);
      const all = director.bringIntoView(['D'], 0);
      return [all, Math.sign(rotate(director.picture(2_000).toCamera, NORMALS.F)[0])];
    };
    // Held with green in front, orange is on the right.
    expect(turnOf('FL')).toEqual([true, -1]);
    expect(turnOf('FR')).toEqual([true, 1]);
    expect(turnOf('UB')[0]).toBe(false);
  });

  it('is marked in the plain drawing too, with the way there', () => {
    const drawing = flatDrawing(pictureOf({ state: applyTurns(SOLVED, 'B'), hold: SOLVING_HOLD, highlight: { pieces: ['D'], goals: [{ piece: 'UB', place: 'FL' }] } }));
    expect(drawing.match(/fill="#0063d8" fill-opacity/g)).toHaveLength(1);
    expect(drawing.match(/fill="none" stroke="#0063d8"/g)).toHaveLength(1);
  });
});

describe('looking around', () => {
  it('peeks at the far side, waits, comes back and says so', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    const start = director.picture(0).toCamera;
    let ended = false;
    let back = 0;
    let furthest = 0;
    director.peek(null, 0, () => { ended = true; });
    play(director, 0, 9_000, ({ toCamera }, now) => {
      if (ended && !back) back = now;
      furthest = Math.max(furthest, angleBetween(start, toCamera));
    });
    expect(back).toBeGreaterThan(1_200);
    expect(back).toBeLessThan(2_000);
    expect(furthest).toBeGreaterThan(2);
    expect(angleBetween(director.picture(9_000).toCamera, start)).toBeLessThan(1e-9);
  });

  it('says when a piece needs a peek', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    director.show(applyTurns(SOLVED, "U R U' B"));
    expect(director.bringIntoView(['UB'], 0)).toBe(false);
    expect(director.bringIntoView(['DF'], 0)).toBe(true);
  });

  it('is right about what will be seen, straight after a new hold or a turn', () => {
    /** What can be seen once everything has stopped. */
    const seen = (director: Director, now: number) => {
      let last = director.picture(now);
      play(director, now, now + 5_000, (picture) => { last = picture; });
      return (name: string) => readable(placedStickers(stickersOf(last.pieces), last.pieces, ({ piece }) => piece === pieceIndex(name)), last.toCamera).length > 0;
    };
    for (const { name } of PIECES) {
      const held = new Director({ hold: WHITE_UP });
      held.picture(0);
      held.setHold(SOLVING_HOLD);
      expect(held.heldAs).toEqual(SOLVING_HOLD);
      const said = held.bringIntoView([name], 1);
      expect(seen(held, 1)(name), `${name} after a hold`).toBe(said);
      for (const turn of ['R', "U'", 'F', "D'", 'B', 'L']) {
        const turned = new Director({ hold: SOLVING_HOLD });
        turned.picture(0);
        turned.turn(parseTurn(turn), 1);
        const promised = turned.bringIntoView([name], 1);
        expect(seen(turned, 1)(name), `${name} after ${turn}`).toBe(promised);
      }
    }
  });

  it('peeks at a piece from where the cube is going', () => {
    for (const hold of HOLDS) {
      const [director, there] = [new Director({ hold: SOLVING_HOLD }), new Director({ hold })];
      const furthest = (each: Director) => {
        each.peek(['UB'], 0, () => {});
        let at = each.picture(0).toCamera;
        // The peek has arrived by now, and waits.
        play(each, 0, 900, ({ toCamera }) => { at = toCamera; });
        return at;
      };
      director.picture(0);
      director.setHold(hold);
      expect(angleBetween(furthest(director), furthest(there))).toBeLessThan(1e-6);
    }
  });

  it('goes on from where it is when touched again', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    let before = director.picture(0).toCamera;
    const step = (now: number) => {
      const after = director.picture(now).toCamera;
      const moved = angleBetween(before, after) / DEGREE;
      before = after;
      return moved;
    };
    for (let i = 1; i <= 20; i++) {
      director.drag(4, 0, i * 16);
      expect(step(i * 16)).toBeLessThan(5);
    }
    director.release(320);
    step(336);
    // Touched again while it springs back, then during a peek.
    director.drag(1, 0, 340);
    expect(step(352)).toBeLessThan(2);
    let ended = false;
    director.peek(null, 360, () => { ended = true; });
    for (let now = 368; now < 700; now += 16) step(now);
    director.drag(1, 0, 700);
    expect(ended).toBe(true);
    expect(step(716)).toBeLessThan(2);
  });

  it('lets a peek end when there will be no more pictures', () => {
    const director = new Director();
    let ended = false;
    director.peek(null, 0, () => { ended = true; });
    director.release(200);
    director.picture(200);
    expect(ended).toBe(false);
    director.stop();
    expect(ended).toBe(true);
  });

  it('springs back after a drag, and a hold does not change under it', () => {
    const director = new Director({ hold: WHITE_UP });
    const start = director.picture(0).toCamera;
    director.drag(70, 20, 0);
    expect(angleBetween(director.picture(16).toCamera, start)).toBeGreaterThan(1);
    expect(director.heldAs).toEqual(WHITE_UP);
    director.release(20);
    play(director, 20, 1_000);
    expect(angleBetween(director.picture(1_000).toCamera, start)).toBeLessThan(1e-9);
  });
});

describe('the plain drawing', () => {
  it('shows the same 27 stickers', () => {
    const drawing = flatDrawing(pictureOf({ state: SOLVED, hold: SOLVING_HOLD }));
    // Yellow up, green in front, orange on the right.
    for (const colour of ['#ffec00', '#12bf1c', '#ff7600']) expect(drawing.split(`fill="${colour}"`).length - 1).toBe(9);
    for (const colour of ['#eeeeec', '#0063d8', '#d8100c']) expect(drawing).not.toContain(`fill="${colour}"`);
  });
});

describe('sharpness', () => {
  /** Runs a movement of 100 frames and then the empty frames it asks for. Returns the ratios it was drawn at. */
  const move = (sharpness: Sharpness, start: number, drawing: (ratio: number) => number, screen = 8) => {
    const used = new Set<number>();
    let now = start;
    const wait = (work: number) => { now += Math.max(1, Math.ceil(work / screen)) * screen; };
    for (let i = 0; i < 100; i++) { sharpness.frame(now); used.add(sharpness.ratio); wait(drawing(sharpness.ratio)); }
    for (let i = 0; sharpness.unsure; i++) { sharpness.rest(now); wait(0); expect(i).toBeLessThan(20); }
    return [...used];
  };
  const three = () => new Sharpness(() => 3);

  it('stays sharp on a fast phone, and never passes the limit', () => {
    expect(move(three(), 0, () => 7)).toEqual([3]);
    expect(new Sharpness(() => 4).ratio).toBe(3);
    expect(new Sharpness(() => 1).ratio).toBe(1);
  });
  it('steps down between movements when drawing is slow, as far as it has to', () => {
    const sharpness = three();
    const slow = (ratio: number) => ratio * ratio * 6;
    expect([0, 1, 2, 3].map((i) => move(sharpness, i * 1e5, slow))).toEqual([[3], [2], [1.5], [1.5]]);
    const other = three();
    expect([0, 1, 2].map((i) => move(other, i * 1e5, (ratio) => (ratio > 2 ? 30 : 15)))).toEqual([[3], [2], [2]]);
  });
  it('never changes when the phone itself limits the frames, as in Low Power Mode', () => {
    const sharpness = three();
    for (let i = 0; i < 6; i++) expect(move(sharpness, i * 1e5, () => 7, 1000 / 30)).toEqual([3]);
  });
  it('counts a frame once when two cubes are drawn in it', () => {
    const sharpness = three();
    for (let i = 0; i < 400; i++) { sharpness.frame(i * 33); sharpness.frame(i * 33); }
    expect(sharpness.unsure).toBe(true);
    expect(sharpness.ratio).toBe(3);
  });
});
