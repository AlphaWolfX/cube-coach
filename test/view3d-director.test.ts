import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOLDS, SCRAMBLE_HOLD, SOLVING_HOLD, readAlg } from '../src/cube/hold';
import { FACES, NORMALS, SOLVED, applyTurns, formatTurn, parseTurn } from '../src/cube/state';
import { Director, type Highlight } from '../src/view3d/director';
import { flatDrawing } from '../src/view3d/flat';
import { ARROW_COLOURS } from '../src/view3d/painter';
import { axisVector } from '../src/view3d/motion';
import { holdTurn, placedStickers, readable } from '../src/view3d/look';
import type { Picture } from '../src/view3d/painter';
import { PIECES, pieceIndex, stickersOf } from '../src/view3d/pieces';
import { DEGREE, STILL, angleBetween, around, multiply } from '../src/view3d/quat';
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
    expect(director.setHold(SCRAMBLE_HOLD)).toBe(true);
    expect(director.setHold(SCRAMBLE_HOLD)).toBe(false);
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
      const { middle, turns } = readAlg(text, SCRAMBLE_HOLD)[0];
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

describe('the outline of an empty place', () => {
  /** Where it is now, as the middle of the piece it's on and the way it faces, before the turning layer. */
  const at = (picture: Picture) => {
    const { piece, axis } = picture.outline!;
    return { at: picture.pieces[piece].at, normal: stickersOf(picture.pieces).find((sticker) => sticker.piece === piece && sticker.axis === axis)!.normal };
  };
  const facing = (normal: readonly number[]) => FACES.find((face) => NORMALS[face].every((v, k) => Math.abs(v - normal[k]) < 1e-6));

  it('is on the side of whatever is there, the one of its own colour if it has that', () => {
    for (const state of [SOLVED, applyTurns(SOLVED, "R U F' L2 B")]) for (const [place, colour, side] of [['UF', 'R', 'F'], ['UL', 'R', 'L'], ['RF', 'R', 'R'], ['UBR', 'R', 'R'], ['UBR', 'L', 'B']] as const) {
      const director = new Director({ hold: SCRAMBLE_HOLD });
      director.show(state);
      director.highlight({ pieces: ['U'], gap: { place, colour } }, 0);
      const picture = director.picture(1_000);
      expect(picture.outline).toMatchObject({ colour, strength: 1 });
      expect([place, at(picture).at, facing(at(picture).normal)]).toEqual([place, PIECES[pieceIndex(place)].home, side]);
    }
  });

  it('goes along with a white turn, also halfway, and stays where it is for the others', () => {
    const director = new Director({ hold: SOLVING_HOLD });
    director.highlight({ pieces: ['U'], gap: { place: 'UF', colour: 'R' } }, 0);
    const before = director.picture(1_000).outline!.piece;
    director.turn(parseTurn('U'), 1_000);
    const half = director.picture(1_040);
    expect(half.turning.angles.some((angle) => Math.abs(angle) > 0.1)).toBe(true);
    expect(half.outline!.piece).toBe(before);
    expect(facing(at(director.picture(3_000)).normal)).toBe('L');
    director.turn(parseTurn('L'), 3_000);
    const after = director.picture(5_000);
    expect([facing(at(after).normal), after.outline!.piece === before]).toEqual(['L', false]);
    // Told again where it is, it goes there.
    expect(director.highlight({ pieces: ['U'], gap: { place: 'UF', colour: 'R' } }, 5_000)).toBe(true);
    expect(facing(at(director.picture(7_000)).normal)).toBe('F');
    director.highlight({ pieces: ['U'] }, 7_000);
    expect(director.picture(7_050).outline!.strength).toBeLessThan(1);
    expect(director.picture(9_000).outline).toBeNull();
  });

  it('is empty in the plain drawing too', () => {
    const drawing = flatDrawing(pictureOf({ state: SOLVED, hold: SOLVING_HOLD, highlight: { pieces: ['D'], gap: { place: 'FL', colour: 'B' } } }));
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
      const held = new Director({ hold: SCRAMBLE_HOLD });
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
    const director = new Director({ hold: SCRAMBLE_HOLD });
    const start = director.picture(0).toCamera;
    director.drag(70, 20, 0);
    expect(angleBetween(director.picture(16).toCamera, start)).toBeGreaterThan(1);
    expect(director.heldAs).toEqual(SCRAMBLE_HOLD);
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
