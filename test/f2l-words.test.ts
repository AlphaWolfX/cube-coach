import { describe, expect, it } from 'vitest';
import { COLOUR, type Hold, SOLVING_HOLD, algTurns, heldFace, rotateHold } from '../src/cube/hold';
import {
  CORNER_SLOTS, EDGE_SLOTS, FACELETS, FACES, type Face, SOLVED, type Turn, applyTurn, applyTurns, formatTurns, fromPieces,
  invertTurns, parseTurns, toPieces,
} from '../src/cube/state';
import { SLOTS, type Slot, type Way, pairSolved, waysToSolve } from '../src/f2l';

/**
 * Reads what the coach says about each step and checks it turn by turn on the stickers,
 * without using the coach's own tables. A sentence nothing here knows is a failure.
 */
type Piece = 'corner' | 'edge';
/** The side each of a piece's colours is showing on. */
type Shown = Record<string, Face>;

const sideOf = (facelet: number) => FACES[Math.floor(facelet / 9)];
const find = (state: string, places: number[][], colours: string): number[] =>
  places.find((place) => place.length === colours.length && place.every((i) => colours.includes(state[i])))!;
const faceOf = (colour: string): Face => (Object.keys(COLOUR) as Face[]).find((face) => COLOUR[face] === colour)!;
const slotOf = (name: string): Slot => SLOTS.find((slot) => name.split('-').every((colour) => slot.includes(faceOf(colour))))!;
const crossWhole = (state: string) => [1, 3, 5, 7, 10, 19, 37, 46].every((i) => state[i] === SOLVED[i]);

/** The cube through one step. `lined` is just before the first side is opened, and `opened` just after. */
class Seen {
  readonly states: string[];
  readonly turns: Turn[];
  readonly lined: number;
  readonly opened: number;
  readonly end: number;
  constructor(readonly slot: Slot, before: string, turns: string) {
    this.turns = parseTurns(turns);
    this.states = [before];
    for (const turn of this.turns) this.states.push(applyTurn(this.states.at(-1)!, turn));
    this.end = this.turns.length;
    this.lined = this.turns.findIndex(({ face }) => face !== 'D');
    this.opened = this.lined + 1;
  }
  private at(piece: Piece, i: number): number[] {
    return piece === 'corner' ? find(this.states[i], CORNER_SLOTS, `U${this.slot}`) : find(this.states[i], EDGE_SLOTS, this.slot);
  }
  shown(piece: Piece, i: number): Shown {
    return Object.fromEntries(this.at(piece, i).map((facelet) => [this.states[i][facelet], sideOf(facelet)]));
  }
  top = (piece: Piece, i: number): boolean => Object.values(this.shown(piece, i)).includes('D');
  /** The slot a piece is in, or null. */
  in = (piece: Piece, i: number): Slot | null =>
    SLOTS.find((slot) => !this.top(piece, i) && [...slot].every((face) => Object.values(this.shown(piece, i)).includes(face as Face))) ?? null;
  home = (piece: Piece, i: number): boolean => Object.entries(this.shown(piece, i)).every(([colour, face]) => colour === face);
  moves = (piece: Piece, i: number, j: number): boolean => JSON.stringify(this.shown(piece, i)) !== JSON.stringify(this.shown(piece, j));
  /** How many colours the two show on the same side. */
  same = (i: number): number => [...this.slot].filter((colour) => this.shown('corner', i)[colour] === this.shown('edge', i)[colour]).length;
  touch(i: number): boolean {
    const [a, b] = [this.at('corner', i), this.at('edge', i)].map((place) => FACELETS[place[0]].position);
    return a.reduce((sum, v, axis) => sum + Math.abs(v - b[axis]), 0) === 1;
  }
  match = (i: number): boolean => this.touch(i) && this.same(i) === 2;
  together = (i: number): boolean => this.match(i) && this.top('corner', i) && this.top('edge', i);
  whiteUp = (i: number): boolean => this.shown('corner', i).U === 'D';
}

/** What a sentence can look back or forward to. */
interface Around { hold: Hold; earlier: Seen[]; later: Seen[] }
type Check = (seen: Seen, said: string[], around: Around) => boolean;

const other = (piece: Piece): Piece => (piece === 'corner' ? 'edge' : 'corner');
const opens = (s: Seen, colour: string) => s.turns[s.lined].face === faceOf(colour);
const isTowardsYou = (s: Seen, hold: Hold): boolean => {
  const { face, quarters } = s.turns[s.lined];
  const held = heldFace(hold, face);
  return (held === 'R' && quarters === 3) || (held === 'L' && quarters === 1);
};
/** The first turn is of the top and moves only this piece. */
const setsOnly = (s: Seen, piece: Piece) => s.lined === 1 && s.moves(piece, 0, 1) && !s.moves(other(piece), 0, 1);
const liftsOut = (s: Seen, piece: Piece) => !s.top(piece, 0) && s.top(piece, s.end);
/** The next turn of the top, in this step or the one after, moves only this piece. */
function nextTopMovesOnly(s: Seen, from: number, piece: Piece, later: Seen[]): boolean {
  const [step, i] = from < s.end ? [s, from] : [later[0], 0];
  return step.turns[i].face === 'D' && step.moves(piece, i, i + 1) && !step.moves(other(piece), i, i + 1);
}
/** Where a piece is when it's next on top with the cross whole. */
const nextOnTop = (piece: Piece, later: Seen[]): [Seen, number] => {
  for (const step of later) for (let i = 1; i <= step.end; i++) if (crossWhole(step.states[i]) && step.top(piece, i)) return [step, i];
  throw new Error('It never comes out');
};
const topColour = (s: Seen, i: number) => Object.entries(s.shown('edge', i)).find(([, face]) => face === 'D')![0];
/** Then white is what the step is for, and that has to be what's said. */
const tipsWhite = (s: Seen) => s.whiteUp(0) && s.top('corner', s.end) && !s.whiteUp(s.end);
const wasParked = (piece: Piece, earlier: Seen[]) => earlier.some((step) => step.top(piece, 0) && !step.top(piece, step.end));

const CHECKS: [RegExp, Check][] = [
  [/^Both are in the (\S+) slot: lift them out\.$/, (s, [slot]) =>
    s.in('corner', 0) === slotOf(slot) && s.in('edge', 0) === slotOf(slot) && slotOf(slot) !== s.slot && liftsOut(s, 'corner') && liftsOut(s, 'edge')],
  [/^The (corner|edge) is (twisted|flipped): lift both out to fix it\.$/, (s, [piece, word]) =>
    s.in('corner', 0) === s.slot && s.in('edge', 0) === s.slot && !s.home(piece as Piece, 0) && s.home(other(piece as Piece), 0)
    && word === (piece === 'corner' ? 'twisted' : 'flipped') && liftsOut(s, 'corner') && liftsOut(s, 'edge')],
  [/^The corner’s twisted and the edge is flipped: lift both out\.$/, (s) =>
    s.in('corner', 0) === s.slot && s.in('edge', 0) === s.slot && !s.home('corner', 0) && !s.home('edge', 0) && liftsOut(s, 'corner') && liftsOut(s, 'edge')],
  [/^They’re already together in the (\S+) slot: lift them out as one\.$/, (s, [slot]) =>
    s.in('corner', 0) === slotOf(slot) && s.in('edge', 0) === slotOf(slot) && s.states.every((_, i) => s.match(i)) && s.top('corner', s.end) && s.top('edge', s.end)],

  [/^The (corner|edge)’s in the (\S+) slot: lift it out\.$/, (s, [piece, slot]) =>
    s.in(piece as Piece, 0) === slotOf(slot) && slotOf(slot) !== s.slot && liftsOut(s, piece as Piece)],
  [/^Turn the (corner|edge) into place, then lift the (corner|edge) out of the (\S+) slot\.$/, (s, [set, piece, slot]) =>
    setsOnly(s, set as Piece) && set !== piece && s.in(piece as Piece, 0) === slotOf(slot) && slotOf(slot) !== s.slot && liftsOut(s, piece as Piece)],
  [/^The (corner|edge) went in without the (corner|edge): lift it back out\.$/, (s, [piece, without], { earlier }) =>
    s.home(piece as Piece, 0) && !s.home(without as Piece, 0) && !wasParked(piece as Piece, earlier) && liftsOut(s, piece as Piece)],
  [/^Turn the (corner|edge) into place, then lift the (corner|edge) back out\.$/, (s, [set, piece], { earlier }) =>
    setsOnly(s, set as Piece) && set !== piece && s.home(piece as Piece, 0) && !wasParked(piece as Piece, earlier) && liftsOut(s, piece as Piece)],
  [/^The (corner|edge)’s in its slot, but (twisted|flipped): lift it out\.$/, (s, [piece, word], { earlier }) =>
    s.in(piece as Piece, 0) === s.slot && !s.home(piece as Piece, 0) && word === (piece === 'corner' ? 'twisted' : 'flipped')
    && !wasParked(piece as Piece, earlier) && liftsOut(s, piece as Piece)],
  [/^Turn the (corner|edge) into place, then lift out the (twisted|flipped) (corner|edge)\.$/, (s, [set, word, piece], { earlier }) =>
    setsOnly(s, set as Piece) && set !== piece && s.in(piece as Piece, 0) === s.slot && !s.home(piece as Piece, 0)
    && word === (piece === 'corner' ? 'twisted' : 'flipped') && !wasParked(piece as Piece, earlier) && liftsOut(s, piece as Piece)],
  [/^Lift the (corner|edge) out while the (corner|edge) ducks down\.$/, (s, [piece, down]) =>
    s.lined === 0 && !s.top(piece as Piece, 0) && s.top(piece as Piece, 1) && s.top(down as Piece, 0) && !s.top(down as Piece, 1)],
  [/^(Corner|Edge) to the (\w+) side: it ducks down as the (corner|edge) comes up\.$/, (s, [down, side, piece]) => {
    const ducks = down.toLowerCase() as Piece;
    return setsOnly(s, ducks) && Object.values(s.shown(ducks, 1)).includes(faceOf(side)) && opens(s, side)
      && !s.top(ducks, 2) && !s.top(piece as Piece, 1) && s.top(piece as Piece, 2);
  }],

  [/^White can’t go in facing up: turning (\w+) tips it to the side\.$/, (s, [side]) =>
    s.whiteUp(0) && opens(s, side) && s.lined === 0 && s.top('corner', s.end) && !s.whiteUp(s.end)],
  [/^White’s facing up\. Bring it round so turning (\w+) tips it sideways\.$/, (s, [side]) =>
    s.lined === 1 && s.moves('corner', 0, 1) && s.whiteUp(1) && opens(s, side) && s.top('corner', s.end) && !s.whiteUp(s.end)],
  [/^Turning (\w+) lifts the edge out and tips white to the side\.$/, (s, [side]) =>
    opens(s, side) && s.lined === 0 && s.whiteUp(0) && !s.whiteUp(s.end) && liftsOut(s, 'edge')],
  [/^Turn the corner into place: opening (\w+) lifts the edge and tips white sideways\.$/, (s, [side]) =>
    setsOnly(s, 'corner') && opens(s, side) && s.whiteUp(1) && !s.whiteUp(s.end) && s.top('corner', s.end) && !s.top('edge', 1) && s.top('edge', 2)],

  [/^They touch but clash: hide the (corner|edge) while the (corner|edge) moves away\.$/, (s, [down], around) =>
    !s.whiteUp(0) && s.same(0) === 0 && parts(s, down as Piece, around)],
  [/^Only one color matches: hide the (corner|edge) while the (corner|edge) moves away\.$/, (s, [down], around) =>
    !s.whiteUp(0) && s.same(0) === 1 && parts(s, down as Piece, around)],
  [/^White’s up, so they don’t match yet: hide the (corner|edge) to part them\.$/, (s, [down], around) =>
    s.whiteUp(0) && s.same(0) < 2 && parts(s, down as Piece, around)],
  [/^Hide the (corner|edge), so the next top turn moves only the (corner|edge)\.$/, (s, [down, moved], { later }) =>
    s.top(down as Piece, s.lined) && !s.top(down as Piece, s.opened) && nextTopMovesOnly(s, s.opened, moved as Piece, later)],
  [/^Swing the corner round first, so it’s right when the edge comes out\.$/, (s, _, { later }) => {
    const [step, i] = nextOnTop('edge', later);
    return s.top('corner', 0) && s.top('corner', s.end) && s.moves('corner', 0, s.end) && !s.top('edge', 0) && !s.top('edge', s.end) && !step.whiteUp(i);
  }],

  [/^Drop the corner in for now, so white comes back out sideways\.$/, (s, _, { later }) => {
    const [step, i] = nextOnTop('corner', later);
    return s.whiteUp(0) && !s.top('corner', s.end) && !step.whiteUp(i);
  }],
  [/^Drop the edge in for now: it comes back out turned over\.$/, (s, _, { later }) =>
    s.top('edge', 0) && !s.top('edge', s.end) && !tipsWhite(s) && topColour(s, 0) !== topColour(...nextOnTop('edge', later))],
  [/^Drop the (corner|edge) in for now: the next top turn moves only the (corner|edge)\.$/, (s, [piece, moved], { later }) =>
    s.top(piece as Piece, 0) && !s.top(piece as Piece, s.end) && !tipsWhite(s) && nextTopMovesOnly(s, s.end, moved as Piece, later)],
  [/^Now lift the (corner|edge) back out\.$/, (s, [piece], { earlier }) => wasParked(piece as Piece, earlier) && liftsOut(s, piece as Piece)],

  [/^Open (\w+) and keep it open: the (corner|edge) comes up\.$/, (s, [side, piece], { later }) =>
    opens(s, side) && s.end === 1 && liftsOut(s, piece as Piece) && !opens(later[0], side)],
  [/^Now lift the (corner|edge) out too, then close\.$/, (s, [piece], { earlier }) =>
    !crossWhole(s.states[0]) && liftsOut(s, piece as Piece) && s.top(other(piece as Piece), s.end) && closes(s, earlier)],
  [/^Now lift the (corner|edge) out to meet it(, then close)?\.$/, (s, [piece, close], { earlier }) =>
    liftsOut(s, piece as Piece) && !s.match(s.lined) && s.together(s.end) && closes(s, earlier) === !!close],
  [/^Turn the (corner|edge) to its (corner|edge), then lift them out together( and close)?\.$/, (s, [set, piece, close], { earlier }) =>
    setsOnly(s, set as Piece) && !s.match(0) && s.match(1) && liftsOut(s, piece as Piece) && s.together(s.end) && closes(s, earlier) === !!close],
  [/^Now lift the (corner|edge) out: closing (\w+) brings them together\.$/, (s, [piece, side], { earlier }) =>
    liftsOut(s, piece as Piece) && s.turns.at(-1)!.face === faceOf(side) && closes(s, earlier) && !s.match(s.end - 1) && s.together(s.end)],
  [/^They’re already over the gap: just close\.$/, (s) => s.end === 1 && s.together(0) && pairSolved(s.states[1], s.slot)],

  [/^Opening (\w+) lifts the corner straight to its edge\.$/, (s, [side]) =>
    opens(s, side) && s.in('corner', 0) === s.slot && s.top('corner', s.opened) && !s.match(s.lined) && s.match(s.opened)],
  [/^The corner’s in the (\S+) slot: opening (\w+) lifts it to its edge\.$/, (s, [slot, side]) =>
    opens(s, side) && s.in('corner', 0) === slotOf(slot) && slotOf(slot) !== s.slot && s.top('corner', s.opened) && !s.match(s.lined) && s.match(s.opened)],
  [/^White’s facing up: opening (\w+) tips the corner and lifts its edge to it\.$/, (s, [side]) =>
    opens(s, side) && s.whiteUp(0) && !s.whiteUp(s.opened) && !s.top('edge', s.lined) && s.top('edge', s.opened) && !s.match(0) && s.match(s.opened)],
  [/^They match, but white’s facing up: opening (\w+) tips them over together\.$/, (s, [side]) =>
    opens(s, side) && s.lined === 0 && s.whiteUp(0) && s.match(0) && s.match(1) && !s.whiteUp(1)],
  [/^Slide them away, so closing doesn’t take them back down\.$/, (s) => {
    const straight = new Seen(s.slot, s.states[0], formatTurns([s.turns[1]]));
    return s.end === 2 && s.turns[0].face === 'D' && s.match(0) && s.together(2) && !straight.together(1);
  }],
  [/^The (corner|edge) slides over; closing lifts the (corner|edge) to meet it\.$/, (s, [slider, piece]) =>
    s.end === 2 && setsOnly(s, slider as Piece) && !s.moves(slider as Piece, 1, 2) && !s.top(piece as Piece, 1) && !s.match(1) && s.together(2)],
  [/^The corner slides over its edge; closing lifts them together\.$/, (s) =>
    s.end === 2 && setsOnly(s, 'corner') && !s.match(0) && s.match(1) && !s.top('edge', 1) && s.together(2)],
  [/^Turn the top, then close: the corner swings round to its edge\.$/, (s) =>
    s.end === 2 && s.turns[0].face === 'D' && s.top('corner', 1) && s.moves('corner', 1, 2) && !s.moves('edge', 1, 2) && !s.match(1) && s.together(2)],
  [/^(Put the corner|The corner’s) above its slot\. The edge’s side is (\w+), so open (\w+)\.$/, (s, [how, shows, side]) => {
    const above = (['D', ...s.slot] as Face[]).every((face) => Object.values(s.shown('corner', s.lined)).includes(face));
    return above && (how === 'Put the corner') === (s.lined === 1) && s.top('edge', s.lined) && s.shown('edge', s.lined)[faceOf(shows)] !== 'D' && shows === side && opens(s, side)
      && !s.match(s.lined) && s.match(s.opened) && !s.moves('edge', s.lined, s.opened) && s.top('corner', s.opened);
  }],

  [/^They match\. Move them clear, so opening (\w+) doesn’t drag them along\.$/, (s, [side]) => {
    const straight = new Seen(s.slot, s.states[0], formatTurns([s.turns[s.lined]]));
    return s.together(0) && s.lined === 1 && opens(s, side) && !s.moves('corner', 1, 2) && !s.moves('edge', 1, 2)
      && (straight.moves('corner', 0, 1) || straight.moves('edge', 0, 1));
  }],
  [/^They match: just open (\w+)( toward you)?\.$/, (s, [side, towards], { hold }) =>
    s.together(0) && s.end === 1 && opens(s, side) && s.together(1) && isTowardsYou(s, hold) === !!towards],
  [/^Slide them into the gap and close\.$/, (s) => s.end === 2 && s.turns[0].face === 'D' && s.together(0) && pairSolved(s.states[2], s.slot)],
];

/** One goes down as a side opens, and by the time it's back they don't touch any more. */
const parts = (s: Seen, down: Piece, { later }: Around): boolean =>
  s.touch(0) && s.top(down, s.lined) && !s.top(down, s.opened) && nextTopMovesOnly(s, s.opened, other(down), later) && !s.touch(s.end);
/** The step ends by closing the side the one before it opened. */
const closes = (s: Seen, earlier: Seen[]): boolean => crossWhole(s.states[s.end]) && s.turns.at(-1)!.face === earlier.at(-1)!.turns[0].face;

/** What's wrong with what's said about a way, if anything. */
function wrong(start: string, way: Way): string[] {
  const steps: Seen[] = [];
  for (const { turns } of way.steps) steps.push(new Seen(way.slot, steps.at(-1)?.states.at(-1) ?? start, turns));
  return way.steps.flatMap(({ say }, i) => {
    const found = CHECKS.flatMap(([pattern, check]) => {
      const said = pattern.exec(say);
      return said ? [check(steps[i], said.slice(1), { hold: way.hold, earlier: steps.slice(0, i), later: steps.slice(i + 1) })] : [];
    });
    const long = say.split(' ').length > 14;
    return found.length === 1 && found[0] && !long ? [] : [`${long ? 'Too long' : found.length ? 'False' : 'Unknown'}: "${say}" ${way.held}`];
  });
}

/** A cube with only this pair's pieces moved. Other pieces swap places with them. */
function place(slot: number, cornerPlace: number, twist: number, edgePlace: number, flip: number): string {
  const pieces = toPieces(SOLVED);
  [pieces.cp[slot], pieces.cp[cornerPlace]] = [pieces.cp[cornerPlace], slot];
  [pieces.ep[slot + 8], pieces.ep[edgePlace]] = [pieces.ep[edgePlace], slot + 8];
  pieces.co[cornerPlace] = twist;
  pieces.eo[edgePlace] = flip;
  return fromPieces(pieces);
}
const everyPlace = (slot: number): string[] => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((c) => [0, 1, 2].flatMap((twist) =>
  [4, 5, 6, 7, 8, 9, 10, 11].flatMap((e) => [0, 1].map((flip) => place(slot, c, twist, e, flip)))))
  .filter((state) => !pairSolved(state, SLOTS[slot]));

const cube = (held: string, hold = SOLVING_HOLD) => formatTurns(algTurns(held, hold));
const from = (held: string) => applyTurns(SOLVED, cube(held));
const steps = (state: string, slot: Slot, hold = SOLVING_HOLD, rank = 0) =>
  waysToSolve(state, slot, hold)[rank].steps.map(({ held, say }) => `${held}: ${say}`);

describe('what the coach says', () => {
  it('is true and short for the best way from every position', () => {
    const keys = new Set<string>();
    // Every position for a front and a back slot. The other two are mirror images, so some will do.
    for (const [slot, step] of [[1, 1], [2, 1], [0, 7], [3, 7]]) {
      for (const state of everyPlace(slot).filter((_, i) => i % step === 0)) {
        const [way] = waysToSolve(state, SLOTS[slot], SOLVING_HOLD, 1);
        way.steps.forEach(({ key }) => keys.add(key));
        expect(wrong(state, way), state).toEqual([]);
      }
    }
    expect(keys.size).toBeGreaterThan(35);
  }, 20_000);

  it('is true for the other ways it offers too', () => {
    for (const slot of [0, 1, 2, 3]) {
      for (const state of everyPlace(slot).filter((_, i) => i % 11 === slot)) {
        for (const way of waysToSolve(state, SLOTS[slot], rotateHold(SOLVING_HOLD, 'y', ((slot % 3) + 1) as 1))) expect(wrong(state, way), state).toEqual([]);
      }
    }
  }, 20_000);

  it('says the top turn joins the two, when it does', () => {
    expect(steps(from(invertTurns("R U' R' U R U' R'")), 'FL')).toEqual([
      'R: Lift the corner out while the edge ducks down.',
      'U\' R\': The corner slides over its edge; closing lifts them together.',
      'U R: They match. Move them clear, so opening orange doesn’t drag them along.',
      'U\' R\': Slide them into the gap and close.',
    ]);
  });

  it('gives the real reason for putting a piece in for now, and never calls it a mistake', () => {
    const first = (slot: Slot, held: string) => {
      const way = waysToSolve(from(invertTurns(held)), slot, SOLVING_HOLD, 20).find((each) => each.held === held)!;
      return way.steps.slice(0, 2).map(({ say }) => say);
    };
    expect(first('FL', "R U R' F' U F R U R'")).toEqual(['Drop the corner in for now, so white comes back out sideways.', 'Now lift the corner back out.']);
    expect(first('BL', "R' U' R U R' U2 R U' R' U' R")).toEqual(['Drop the edge in for now: the next top turn moves only the corner.', 'Now lift the edge back out.']);
    expect(first('FL', "R U R' F' U2 F R U R'")).toEqual([
      'Drop the edge in for now: it comes back out turned over.', 'Turning green lifts the edge out and tips white to the side.',
    ]);
  });

  it('never talks about an edge coming out when it’s on top', () => {
    const state = 'UUUUUUUUBLRRLRRRFBFFDFFDDFUFDFDDRLRRLLLLLLDBRBBBBBBDDF';
    for (const way of waysToSolve(state, 'FR', { up: 'D', front: 'L' }, 20)) {
      expect(way.steps.map(({ say }) => say).join(' ')).not.toMatch(/edge (comes|back) out/);
    }
  });

  it('names what’s wrong with a pair in its own slot', () => {
    const first = (held: string) => steps(from(invertTurns(held)), 'FL')[0];
    expect(first("F' U F U' R U2 R' U2 R U' R'")).toBe("F' U F: The edge is flipped: lift both out to fix it.");
    expect(first("R U R' U' R U2 R' U' R U R'")).toBe("R U R': The corner is twisted: lift both out to fix it.");
  });

  it('says what’s to be seen when they touch', () => {
    const first = (held: string) => steps(from(held), 'FL')[0].split(': ').slice(1).join(': ');
    expect(first("R U' R' F' U2 F R U' R'")).toBe('White’s up, so they don’t match yet: hide the corner to part them.');
    expect(first("R U' R' U2 R U' R' U' R U' R'")).toBe('Only one color matches: hide the edge while the corner moves away.');
  });

  it('says why the cube is turned', () => {
    const [way] = waysToSolve(from("R' U R U R' U2 R B U B'"), 'BL', SOLVING_HOLD, 1);
    expect(way.rotation).toEqual({ text: 'y', say: 'Turn the cube so blue is on your right, where it opens easily.' });
    for (const slot of [2, 3]) {
      for (const state of everyPlace(slot).filter((_, i) => i % 5 === 0)) {
        for (const { rotation, hold, turns, held } of waysToSolve(state, SLOTS[slot], SOLVING_HOLD)) {
          if (!rotation) continue;
          const [, colour, where] = /^Turn the cube so (\w+) is (on your right|on your left|in front), where it opens easily\.$/.exec(rotation.say)!;
          expect(heldFace(SOLVING_HOLD, faceOf(colour))).toBe('B');
          expect(heldFace(hold, faceOf(colour))).toBe({ 'on your right': 'R', 'on your left': 'L', 'in front': 'F' }[where]);
          expect(turns, held).toContain(faceOf(colour));
        }
      }
    }
  });
});
