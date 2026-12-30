import { describe, expect, it } from 'vitest';
import { SCRAMBLE_HOLD, SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurns, parseTurn } from '../src/cube/state';
import { Director } from '../src/view3d/director';
import { flatDrawing } from '../src/view3d/flat';
import type { Picture } from '../src/view3d/painter';
import { pieceIndex, stickersOf } from '../src/view3d/pieces';
import { angleBetween } from '../src/view3d/quat';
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

  it('refuses a piece that does not exist', () => {
    expect(() => new Director().highlight({ pieces: ['UD'] }, 0)).toThrow('UD');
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
  const feed = (sharpness: Sharpness, start: number, gap: (ratio: number) => number) => {
    let now = start;
    for (let i = 0; i < 200; i++) sharpness.frame((now += gap(sharpness.ratio)));
    return sharpness.ratio;
  };
  it('stays sharp on a fast phone, and never passes the limit', () => {
    expect(feed(new Sharpness(3), 0, () => 16.7)).toBe(3);
    expect(new Sharpness(4).ratio).toBe(3);
    expect(new Sharpness(1).ratio).toBe(1);
  });
  it('steps down when pixels are the problem', () => {
    expect(feed(new Sharpness(3), 0, (ratio) => ratio * ratio * 6)).toBe(1.5);
    expect(feed(new Sharpness(3), 0, (ratio) => (ratio > 2 ? 30 : 15))).toBe(2);
  });
  it('stays sharp when fewer pixels would not help', () => {
    expect(feed(new Sharpness(3), 0, () => 33)).toBe(3);
  });
});
