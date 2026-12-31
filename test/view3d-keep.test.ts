import { describe, expect, it } from 'vitest';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurns, parseTurn } from '../src/cube/state';
import { Director, type Highlight } from '../src/view3d/director';
import { type Look, type Placed, USUAL_LOOK, furtherLooks, holdTurn, lookAngle, lookTurn, marksSeen, placedStickers, readable } from '../src/view3d/look';
import type { Picture } from '../src/view3d/painter';
import { PIECES, pieceIndex, stickersOf } from '../src/view3d/pieces';
import { DEGREE, type Quat, angleBetween, around, multiply } from '../src/view3d/quat';

const HELD = holdTurn(SOLVING_HOLD);
const MIRROR: Look = { turn: -USUAL_LOOK.turn, height: USUAL_LOOK.height };
const CENTRES = ['U', 'D', 'F', 'B', 'L', 'R'];

/** Draws as the page does, until `to`. */
function play(director: Director, from: number, to: number, each?: (picture: Picture, now: number) => void): Picture {
  let last = director.picture(from);
  for (let now = from; now <= to;) {
    last = director.picture(now);
    each?.(last, now);
    now += Math.max(16, Math.min(director.wakeIn ?? 100, 100));
  }
  return last;
}
const stickersIn = ({ pieces }: Picture, wanted: (placed: Placed) => boolean): Placed[] =>
  placedStickers(stickersOf(pieces), pieces, () => true).filter(wanted);
/** The stickers at a place, whatever piece is there. */
const at = (picture: Picture, place: string) => {
  const { home } = PIECES[pieceIndex(place)];
  return stickersIn(picture, ({ at: where }) => where.every((v, k) => v === home[k]));
};
const of = (picture: Picture, piece: string) => stickersIn(picture, ({ sticker }) => sticker.piece === pieceIndex(piece));
const shows = (picture: Picture, placed: Placed[]) => readable(placed, picture.toCamera).length > 0;
/** Seen from one of the two usual sides, as the cube is held. */
const isUsual = ({ toCamera }: Picture, held: Quat = HELD) => [USUAL_LOOK, MIRROR].some((look) => angleBetween(toCamera, multiply(lookTurn(look), held)) < 1e-6);
const fromUsual = ({ toCamera }: Picture, held: Quat = HELD) => Math.min(...[USUAL_LOOK, MIRROR].map((look) => angleBetween(toCamera, multiply(lookTurn(look), held)))) / DEGREE;

/** White is underneath and blue at the back while yellow is up and green in front: the white-blue edge's place can't be seen from either side. */
const BEHIND: Highlight = { pieces: [...CENTRES, 'UB'], goals: [{ piece: 'UB', place: 'UB' }] };
/** The white-blue edge is on top, at the back. */
const AWAY = applyTurns(SOLVED, 'B2');
const marked = (highlight: Highlight, { state = AWAY, calm = false } = {}) => {
  const director = new Director({ hold: SOLVING_HOLD, calm });
  director.show(state);
  director.picture(0);
  director.highlight(highlight, 0);
  director.keepInView(highlight.pieces ?? [], 0, highlight.colour);
  return director;
};

describe('what counts as in view', () => {
  it('is one readable sticker of each piece and of each place', () => {
    const picture = new Director({ hold: SOLVING_HOLD }).picture(0);
    const usual = multiply(lookTurn(USUAL_LOOK), HELD);
    // Underneath and at the back, on the left, and on top.
    const [hidden, left, top] = [at(picture, 'UB'), at(picture, 'RF'), at(picture, 'DF')];
    expect(marksSeen([hidden], usual)).toBe(0);
    expect(marksSeen([top], usual)).toBe(1);
    expect([marksSeen([left, top], usual), marksSeen([left, top], multiply(lookTurn(MIRROR), HELD))]).toEqual([2, 2]);
    expect(marksSeen([hidden, top, left], usual)).toBe(2);
  });

  it('has a look for every place of the cube, none of them more than a quarter turn and a tip away', () => {
    const picture = new Director({ hold: SOLVING_HOLD }).picture(0);
    const looks = [USUAL_LOOK, MIRROR, ...furtherLooks(USUAL_LOOK)];
    for (const { name } of PIECES) {
      if (name.length < 2) continue;
      for (const sticker of at(picture, name)) expect(looks.some((look) => marksSeen([[sticker]], multiply(lookTurn(look), HELD)) === 1), name).toBe(true);
    }
    for (const look of furtherLooks(USUAL_LOOK)) expect(Math.min(lookAngle(look, USUAL_LOOK), lookAngle(look, MIRROR)) / DEGREE).toBeLessThan(100);
  });
});

describe('a mark at the back or underneath', () => {
  it('is looked at from just far enough to see it, and held there while it’s marked', () => {
    const director = marked(BEHIND);
    let furthest = 0;
    const there = play(director, 0, 6_000, (picture) => { furthest = Math.max(furthest, fromUsual(picture)); });
    expect(shows(there, at(there, 'UB'))).toBe(true);
    expect(shows(there, of(there, 'UB'))).toBe(true);
    expect(isUsual(there)).toBe(false);
    // Round to the back, where the piece on top and its place underneath both show. It doesn't spin: never further than where it ends up.
    expect(furthest).toBeLessThan(100);
    expect(fromUsual(there)).toBeCloseTo(furthest, 6);
    // Nothing more moves, and nothing is drawn for it.
    expect(director.wakeIn).toBeNull();
  });

  it('changes nothing when a usual side shows everything that’s marked', () => {
    // Its place on the left: red is there while yellow is up.
    const side: Highlight = { pieces: [...CENTRES, 'UR'], goals: [{ piece: 'UR', place: 'UR' }] };
    const [kept, plain] = [marked(side, { state: applyTurns(SOLVED, 'R2') }), new Director({ hold: SOLVING_HOLD })];
    plain.show(applyTurns(SOLVED, 'R2'));
    plain.picture(0);
    plain.highlight(side, 0);
    plain.bringIntoView(side.pieces!, 0);
    play(kept, 0, 3_000, (picture) => { expect(fromUsual(picture)).toBeLessThan(2 * USUAL_LOOK.turn + 1); });
    expect(angleBetween(play(kept, 3_000, 3_100).toCamera, play(plain, 0, 3_000).toCamera)).toBeLessThan(1e-9);
  });

  it('is not gone after for a whole picture of many pieces, or for centers', () => {
    const cross = ['U', 'UF', 'UR', 'UB', 'UL'];
    for (const pieces of [cross, ['B', 'U'], [...CENTRES]]) expect(isUsual(play(marked({ pieces }, { state: SOLVED }), 0, 3_000)), pieces.join()).toBe(true);
    // One or two pieces are what it's about.
    const about = play(marked({ pieces: [...CENTRES, 'UB'] }, { state: SOLVED }), 0, 3_000);
    expect([isUsual(about), shows(about, of(about, 'UB'))]).toEqual([false, true]);
  });

  it('goes round to a single sticker that tells a case from the back', () => {
    const telling: Highlight = { pieces: [], colour: 'D', stickers: [{ piece: 'DB', side: 'B' }] };
    const there = play(marked(telling, { state: SOLVED }), 0, 3_000);
    expect(shows(there, of(there, 'DB').filter(({ sticker }) => sticker.colour === 'B'))).toBe(true);
    expect(fromUsual(there)).toBeLessThan(100);
    // Never for one that a side shows.
    expect(isUsual(play(marked({ ...telling, stickers: [{ piece: 'DR', side: 'R' }] }, { state: SOLVED }), 0, 3_000))).toBe(true);
  });

  it('is there at once for less movement', () => {
    const director = marked(BEHIND, { calm: true });
    const first = director.picture(1);
    expect([isUsual(first), shows(first, at(first, 'UB'))]).toEqual([false, true]);
  });
});

describe('coming back', () => {
  it('is back at the usual look as soon as nothing is marked', () => {
    const director = marked(BEHIND);
    play(director, 0, 3_000);
    director.highlight(null, 3_000);
    director.setLook(USUAL_LOOK, 3_000);
    const back = play(director, 3_000, 4_000);
    expect(angleBetween(back.toCamera, multiply(lookTurn(USUAL_LOOK), HELD))).toBeLessThan(1e-9);
    expect(play(director, 3_000, 3_600).toCamera).toEqual(back.toCamera);
  });

  it('is back when a turn has brought the piece to where a side shows it', () => {
    const director = marked({ pieces: [...CENTRES, 'UB'] }, { state: SOLVED });
    expect(isUsual(play(director, 0, 3_000))).toBe(false);
    director.turn(parseTurn('B'), 3_000);
    const back = play(director, 3_000, 5_000);
    expect([isUsual(back), shows(back, of(back, 'UB'))]).toEqual([true, true]);
  });

  it('waits for still hands before it goes round, so nothing swings in the middle of an algorithm', () => {
    const director = marked({ pieces: [...CENTRES, 'UB'] }, { state: applyTurns(SOLVED, 'B') });
    expect(isUsual(play(director, 0, 2_000))).toBe(true);
    // Each of these turns hides it, and the next one comes before the hands were still.
    let now = 2_000;
    for (const turn of ["B'", 'B', "B'", 'B', "B'"]) {
      director.turn(parseTurn(turn), now);
      play(director, now, now + 380, (picture) => { expect(fromUsual(picture), `${turn} at ${now}`).toBeLessThan(2 * USUAL_LOOK.turn + 1); });
      now += 400;
    }
    const after = play(director, now, now + 3_000);
    expect([isUsual(after), shows(after, of(after, 'UB'))]).toEqual([false, true]);
  });

  it('gives the mark a moment and is back for the turn’s arrow, which is only ever seen from a usual side', () => {
    const director = marked(BEHIND);
    director.showNext(parseTurn('B2'), 0);
    let [away, arrowAt, backAt] = [0, 0, 0];
    play(director, 0, 8_000, (picture, now) => {
      if (!isUsual(picture)) { away = now; expect(picture.arrow, `an arrow at ${now}`).toBeNull(); }
      if (picture.arrow && !arrowAt) arrowAt = now;
      if (away && isUsual(picture) && !backAt) backAt = now;
      // The way of the piece is there instead, as long as no arrow says how.
      if (now > 1_000 && now < 1_400) expect(picture.paths).toHaveLength(1);
    });
    // Long enough to find it, and no longer.
    expect(away).toBeGreaterThan(1_400);
    expect(backAt).toBeLessThan(2_400);
    expect(arrowAt).toBeGreaterThanOrEqual(backAt);
    expect(arrowAt - backAt).toBeLessThan(500);
    // The same mark doesn't take it round again, turn after turn.
    director.turn(parseTurn('U'), 8_000);
    director.showNext(parseTurn("U'"), 8_010);
    play(director, 8_000, 12_000, (picture, now) => { expect(isUsual(picture) || now < 8_000, `at ${now}`).toBe(true); });
    // Another one has its own moment.
    director.highlight({ pieces: [...CENTRES, 'UL'], goals: [{ piece: 'UB', place: 'UB' }, { piece: 'UL', place: 'UL' }] }, 12_000);
    director.keepInView([...CENTRES, 'UL'], 12_000);
    let again = false;
    play(director, 12_000, 16_000, (picture) => { again ||= !isUsual(picture); });
    expect(again).toBe(true);
    expect(isUsual(director.picture(16_000))).toBe(true);
  });

  it('stays while no turn is due, and leaves when one comes', () => {
    const director = marked(BEHIND);
    expect(isUsual(play(director, 0, 6_000))).toBe(false);
    director.showNext(parseTurn('B2'), 6_000);
    const back = play(director, 6_000, 7_000);
    expect([isUsual(back), !!back.arrow]).toEqual([true, true]);
  });
});

describe('with the real cube tilted', () => {
  /** The cube tipped so far that its underside faces the camera. */
  const tipped = [70, -70].map((by) => multiply(around([1, 0, 0], by * DEGREE), HELD))
    .find((held) => marksSeen([at(new Director().picture(0), 'UB')], multiply(lookTurn(USUAL_LOOK), held)) === 1)!;
  /** The white-blue edge at home: underneath, at the back. */
  const EDGE: Highlight = { pieces: [...CENTRES, 'UB'] };
  const following = (held: Quat) => {
    const director = new Director();
    director.hold(held, 0);
    play(director, 0, 1_000);
    director.highlight(EDGE, 1_000);
    director.keepInView(EDGE.pieces!, 1_000);
    return director;
  };

  it('shows the tilt as it is, and adds nothing when the spot is in view anyway', () => {
    expect(tipped).toBeDefined();
    const there = play(following(tipped), 1_000, 4_000);
    expect(isUsual(there, tipped)).toBe(true);
    expect(shows(there, at(there, 'UB'))).toBe(true);
  });

  it('sits on top of the tilt, and goes when the cube is turned so that the spot shows', () => {
    const director = following(HELD);
    const far = play(director, 1_000, 4_000);
    expect([isUsual(far), shows(far, at(far, 'UB'))]).toEqual([false, true]);
    // A little tilt is still seen, on top of the extra turn.
    const little = multiply(around([0, 1, 0], 5 * DEGREE), HELD);
    director.hold(little, 4_000);
    const tilted = play(director, 4_000, 5_000);
    expect(angleBetween(tilted.toCamera, far.toCamera) / DEGREE).toBeCloseTo(5, 0);
    // Now the hands show it themselves.
    director.hold(tipped, 5_000);
    const back = play(director, 5_000, 7_000);
    expect([isUsual(back, tipped), shows(back, at(back, 'UB'))]).toEqual([true, true]);
    // And when the cube is held straight again, it's looked at from below again.
    director.hold(HELD, 7_000);
    expect(isUsual(play(director, 7_000, 9_000))).toBe(false);
  });

  it('doesn’t wait for a hand to be perfectly still, and doesn’t move while the cube is being turned over', () => {
    const director = following(HELD);
    play(director, 1_000, 4_000);
    // Turned over in a second, in small steps: the extra turn stays as it is until the hands have arrived.
    let before = director.picture(4_000).toCamera;
    for (let i = 1; i <= 20; i++) {
      const now = 4_000 + i * 50;
      director.hold(multiply(around([1, 0, 0], -3.5 * i * DEGREE), HELD), now);
      const { toCamera } = director.picture(now);
      expect(angleBetween(toCamera, before) / DEGREE, `at ${now}`).toBeLessThan(12);
      before = toCamera;
    }
    // Held there by a hand, which trembles by a degree all the time.
    let last = director.picture(5_000);
    for (let now = 5_050; now <= 7_000; now += 50) {
      director.hold(multiply(around([0, 1, 0], Math.sin(now) * DEGREE), tipped), now);
      last = director.picture(now);
    }
    expect(shows(last, of(last, 'UB'))).toBe(true);
    expect(fromUsual(last, tipped)).toBeLessThan(2);
  });
});
