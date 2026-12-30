import { describe, expect, it } from 'vitest';
import { planFor } from '../src/app/walks';
import { COLOUR, SOLVING_HOLD, algTurns, heldFace, rotateHold } from '../src/cube/hold';
import {
  CORNER_SLOTS, EDGE_SLOTS, FACELETS, FACES, type Face, SOLVED, type Turn, applyTurn, applyTurns, formatTurns, fromPieces,
  invertTurns, parseTurns, placeAfter, placeOf, toPieces,
} from '../src/cube/state';
import { type PairGoal, SLOTS, type Slot, type Way, caseOf, pairCases, pairGoals, pairSolved, recapOf, waysToSolve } from '../src/f2l';

/**
 * Reads what the coach says about each turn and checks it on the stickers, without using the coach's own tables.
 * A line nothing here knows is a failure.
 */
type Piece = 'corner' | 'edge';

const sideOf = (facelet: number) => FACES[Math.floor(facelet / 9)];
const faceOf = (colour: string): Face => (Object.keys(COLOUR) as Face[]).find((face) => COLOUR[face] === colour)!;
const crossWhole = (state: string) => [1, 3, 5, 7, 10, 19, 37, 46].every((i) => state[i] === SOLVED[i]);
const other = (piece: Piece): Piece => (piece === 'corner' ? 'edge' : 'corner');

/** The two pieces of a pair, on one cube. */
class Look {
  constructor(readonly slot: Slot, readonly state: string) {}
  private at(piece: Piece): number[] {
    const [places, colours] = piece === 'corner' ? [CORNER_SLOTS, `U${this.slot}`] : [EDGE_SLOTS, this.slot];
    return places.find((place) => place.length === colours.length && place.every((i) => colours.includes(this.state[i])))!;
  }
  /** The side each of a piece's colours is showing on. */
  shown = (piece: Piece): Record<string, Face> => Object.fromEntries(this.at(piece).map((facelet) => [this.state[facelet], sideOf(facelet)]));
  on = (piece: Piece, face: Face): boolean => Object.values(this.shown(piece)).includes(face);
  up = (piece: Piece): boolean => this.on(piece, 'D');
  inOwn = (piece: Piece): boolean => !this.up(piece) && [...this.slot].every((face) => this.on(piece, face as Face));
  home = (piece: Piece): boolean => Object.entries(this.shown(piece)).every(([colour, face]) => colour === face);
  get touch(): boolean {
    const [a, b] = [this.at('corner'), this.at('edge')].map((place) => FACELETS[place[0]].position);
    return a.reduce((sum, v, axis) => sum + Math.abs(v - b[axis]), 0) === 1;
  }
  get match(): boolean { return this.touch && [...this.slot].every((colour) => this.shown('corner')[colour] === this.shown('edge')[colour]); }
  get whiteUp(): boolean { return this.shown('corner').U === 'D'; }
  get solved(): boolean { return pairSolved(this.state, this.slot); }
  after = (turn: Turn): Look => new Look(this.slot, applyTurn(this.state, turn));
}

/** One turn: the cube before and after it. `begin` is when its step began. */
interface Moment { a: Look; b: Look; turn: Turn; next?: Turn; afterNext?: Turn; begin: Look }

const moves = (piece: Piece, a: Look, b: Look) => JSON.stringify(a.shown(piece)) !== JSON.stringify(b.shown(piece));
const onlyMoves = (piece: Piece, a: Look, b: Look) => moves(piece, a, b) && !moves(other(piece), a, b);
const rises = (piece: Piece, a: Look, b: Look) => !a.up(piece) && b.up(piece);
const hides = (piece: Piece, a: Look, b: Look) => a.up(piece) && !b.up(piece);
const stays = (piece: Piece, a: Look, b: Look) => a.up(piece) && b.up(piece);
const bothUp = (look: Look) => look.up('corner') && look.up('edge');
const isWhole = (look: Look) => crossWhole(look.state);
const isTop = (turn?: Turn) => turn?.face === 'D';
/** A side is opened, or closed. */
const opens = ({ a, b, turn }: Moment) => !isTop(turn) && isWhole(a) && !isWhole(b);
const closes = ({ a, turn }: Moment) => !isTop(turn) && !isWhole(a);
const tips = (a: Look, b: Look) => a.whiteUp && b.up('corner') && !b.whiteUp;

const CHECKS: [RegExp, (now: Moment, ...said: string[]) => boolean][] = [
  // Turns of the top.
  [/^Bring the corner above its slot\.$/, ({ a, b, turn, next }) => isTop(turn) && moves('corner', a, b) && isAbove(b) && !isTop(next)],
  [/^They match\. Slide them off the (\w+) side\.$/, ({ a, b, turn, next }, side) => isTop(turn) && a.match && bothUp(a) && next!.face === faceOf(side)
    && !moves('corner', b, b.after(next!)) && !moves('edge', b, b.after(next!)) && (moves('corner', a, a.after(next!)) || moves('edge', a, a.after(next!)))],
  [/^Slide them into their slot\.$/, ({ a, b, turn, next }) => isTop(turn) && a.match && bothUp(a) && b.after(next!).solved],
  [/^Bring the (corner|edge) to the (\w+) side, to hide it\.$/, ({ a, b, turn, next }, piece, side) => isTop(turn) && next!.face === faceOf(side)
    && moves(piece as Piece, a, b) && b.on(piece as Piece, faceOf(side)) && hides(piece as Piece, b, b.after(next!))],
  [/^Move (them|the corner|the edge) out of the way first\.$/, ({ a, b, turn, next }, what) => isTop(turn) && isWhole(a)
    && (what === 'them' ? ['corner', 'edge'] as const : [what.slice(4) as Piece]).some((piece) => moves(piece, a, a.after(next!)) && moves(piece, a, b))
    && (what === 'them' || stays(what.slice(4) as Piece, b, b.after(next!)))],
  [/^First bring the (corner|edge) to its spot\.$/, ({ a, b, turn, next }, piece) => isTop(turn) && isWhole(a) && onlyMoves(piece as Piece, a, b) && !isTop(next)],
  [/^Bring the (corner|edge) across\.$/, ({ a, b, turn }, piece) => isTop(turn) && !isWhole(a) && onlyMoves(piece as Piece, a, b) && !b.up(other(piece as Piece))],
  [/^Bring the (corner|edge) where the (corner|edge) comes up\.$/, ({ a, b, turn, next }, piece, rest) => isTop(turn) && !isWhole(a) && onlyMoves(piece as Piece, a, b) && !b.match
    && rest === other(piece as Piece) && rises(rest as Piece, b, b.after(next!)) && b.after(next!).match],
  [/^Move the (corner|edge) away, to split them\.$/, ({ a, b, turn, next }, piece) => isTop(turn) && !isWhole(a) && onlyMoves(piece as Piece, a, b)
    && rises(other(piece as Piece), b, b.after(next!)) && !b.after(next!).touch],
  [/^Slide the corner onto its edge\.$/, ({ a, b, turn }) => isTop(turn) && onlyMoves('corner', a, b) && !a.match && b.match && !b.up('edge')],
  [/^Slide the edge next to its corner\.$/, ({ a, b, turn }) => isTop(turn) && onlyMoves('edge', a, b) && !a.match && b.match],
  [/^Bring the corner to the (\w+) side\.$/, ({ a, b, turn, next }, side) => isTop(turn) && moves('corner', a, b) && b.on('corner', faceOf(side))
    && next!.face === faceOf(side) && moves('corner', b, b.after(next!))],
  [/^Slide the corner onto the (\w+) side\.$/, ({ a, b, turn, next }, side) => isTop(turn) && moves('corner', a, b) && b.on('corner', faceOf(side))
    && next!.face === faceOf(side) && tips(b, b.after(next!))],
  [/^Bring the (corner|edge) over the slot\.$/, ({ a, b, turn, next }, piece) => isTop(turn) && !isWhole(a) && moves(piece as Piece, a, b)
    && hides(piece as Piece, b, b.after(next!)) && isWhole(b.after(next!))],
  [/^Slide them aside, so they stay up\.$/, ({ a, b, turn, next }) => isTop(turn) && bothUp(b.after(next!)) && !bothUp(a.after(next!))],
  [/^Slide the (corner|edge) aside: it stays up\.$/, ({ a, b, turn, next }, piece) => isTop(turn) && onlyMoves(piece as Piece, a, b)
    && stays(piece as Piece, b, b.after(next!)) && hides(piece as Piece, a, a.after(next!))],
  [/^Slide them aside: white stays sideways\.$/, ({ a, b, turn, next }) => isTop(turn) && !a.whiteUp && !b.after(next!).whiteUp && a.after(next!).whiteUp],
  [/^Turn the top to line them up\.$/, ({ turn }) => isTop(turn)],

  // Opening a side.
  [/^Open (\w+): the corner meets its edge\.$/, (now, side) => opens(now) && now.turn.face === faceOf(side) && isAbove(now.a) && now.a.up('edge')
    && now.a.shown('edge')[faceOf(side)] !== 'D' && now.a.slot.includes(faceOf(side)) && onlyMoves('corner', now.a, now.b) && now.b.match],
  [/^Open (\w+): their slot comes up\.$/, (now, side) => opens(now) && now.turn.face === faceOf(side) && now.a.match && bothUp(now.a) && now.b.match && isTop(now.next) && now.a.slot.includes(now.turn.face)],
  [/^Hide the (corner|edge): now only the (corner|edge) moves\.$/, (now, piece, rest) => opens(now) && hides(piece as Piece, now.a, now.b) && rest === other(piece as Piece)
    && isTop(now.next) && onlyMoves(rest as Piece, now.b, now.b.after(now.next!))],
  [/^Hide the (corner|edge), so they split up\.$/, (now, piece) => opens(now) && now.a.touch && !now.a.match && hides(piece as Piece, now.a, now.b)
    && !now.b.after(now.next!).after(now.afterNext!).touch],
  [/^Lift the (corner|edge) out\.$/, (now, piece) => opens(now) && rises(piece as Piece, now.a, now.b) && stays(other(piece as Piece), now.a, now.b) === now.a.up(other(piece as Piece))],
  [/^Lift the (twisted corner|flipped edge) out\.$/, (now, what) => opens(now) && [what.split(' ')[1] as Piece]
    .every((piece) => rises(piece, now.a, now.b) && now.a.inOwn(piece) && !now.a.home(piece))],
  [/^Lift the (corner|edge) back out\.$/, (now, piece) => opens(now) && rises(piece as Piece, now.a, now.b)],
  [/^The (corner|edge) comes up too\.$/, ({ a, b }, piece) => rises(piece as Piece, a, b) && !isWhole(a)],
  [/^Lift both out\.$/, (now) => opens(now) && rises('corner', now.a, now.b) && rises('edge', now.a, now.b)],
  [/^Lift them out as one\.$/, (now) => opens(now) && rises('corner', now.a, now.b) && rises('edge', now.a, now.b) && now.a.match && now.b.match],
  [/^The (corner|edge) comes up\. Leave it open\.$/, (now, piece) => opens(now) && rises(piece as Piece, now.a, now.b) && ![now.next, now.afterNext].some((turn) => turn?.face === now.turn.face)],
  [/^Open (\w+)\.$/, (now, side) => opens(now) && now.turn.face === faceOf(side)],

  // Either way.
  [/^The (corner|edge) hides, the (corner|edge) (comes|stays) up\.$/, ({ a, b }, down, up, how) => hides(down as Piece, a, b) && (how === 'comes' ? rises : stays)(up as Piece, a, b)],
  [/^The (corner|edge) comes up beside its (corner|edge)\.$/, ({ a, b }, piece) => rises(piece as Piece, a, b) && !a.match && b.match],
  [/^The edge comes up with its corner\.$/, ({ a, b }) => rises('edge', a, b) && b.match],
  [/^White tips to the side(, the edge hides)?\.$/, ({ a, b }, down) => tips(a, b) && hides('edge', a, b) === !!down],
  [/^White tips, the edge comes up\.$/, ({ a, b }) => tips(a, b) && rises('edge', a, b)],
  [/^Both tip over together\.$/, ({ a, b }) => tips(a, b) && a.match && b.match],
  [/^The corner swings around( to its edge)?\.$/, ({ a, b }, meets) => stays('corner', a, b) && moves('corner', a, b) && (!a.match && b.match) === !!meets],

  // Closing it.
  [/^Close (\w+): the pair drops in\.$/, (now, side) => closes(now) && now.turn.face === faceOf(side) && now.b.solved],
  [/^They match: just close (\w+)\.$/, (now, side) => closes(now) && now.turn.face === faceOf(side) && now.a.match && now.b.solved],
  [/^The (corner|edge) goes in, for now\.$/, (now, piece) => closes(now) && hides(piece as Piece, now.a, now.b) && !now.b.solved],
  [/^Both go in, for now\.$/, (now) => closes(now) && hides('corner', now.a, now.b) && hides('edge', now.a, now.b) && !now.b.solved],
  [/^The (corner|edge) comes back up\.$/, (now, piece) => closes(now) && rises(piece as Piece, now.a, now.b) && now.begin.up(piece as Piece)],
  [/^Close (\w+): they stay up\.$/, (now, side) => closes(now) && now.turn.face === faceOf(side) && stays('corner', now.a, now.b) && stays('edge', now.a, now.b)],
  [/^Close (\w+): the (corner|edge) stays up\.$/, (now, side, piece) => closes(now) && now.turn.face === faceOf(side) && stays(piece as Piece, now.a, now.b)],
  [/^Close (\w+) again\.$/, (now, side) => closes(now) && now.turn.face === faceOf(side)],
];
const isAbove = (look: Look) => (['D', ...look.slot] as Face[]).every((face) => look.on('corner', face));

/** What's wrong with the two, on the cube as it is before the turn. */
const WRONG: Record<string, (look: Look) => boolean> = {
  'White’s up.': (look) => look.whiteUp,
  'They don’t match.': (look) => look.touch && !look.match,
  'They’re apart.': (look) => !look.touch,
  'The corner’s stuck in a slot.': (look) => !look.up('corner'),
  'The edge is stuck in a slot.': (look) => !look.up('edge'),
  'Both are in, but wrong.': (look) => look.inOwn('corner') && look.inOwn('edge') && !look.solved,
  'Both are in the wrong slot.': (look) => !look.up('corner') && !look.up('edge') && !look.inOwn('corner') && !look.inOwn('edge'),
  'Free them up.': () => true, 'Pair them up.': () => true, 'They’re a pair: put them in.': (look) => look.match,
  ...Object.fromEntries([...'FRBL'].map((face) => [`The edge is ${COLOUR[face as Face]} on top.`, (look: Look) => look.shown('edge')[face] === 'D'])),
};

const words = (text: string) => text.split(' ').length;
/** These need a few more. */
const LONG = /^(Bring the \w+ where the|They match\. Slide|Bring the \w+ to the \w+ side, to hide it|Move the \w+ out of the way|Hide the \w+: now only|White tips to the side, the edge hides)/;

/** What's wrong with what's said about a way, if anything. */
function wrong(start: string, way: Way): string[] {
  const turns = way.steps.flatMap((step) => parseTurns(step.turns));
  let [state, at] = [start, 0];
  let before = '';
  return way.steps.flatMap((step) => {
    const begin = new Look(way.slot, state);
    expect(step.lines).toHaveLength(parseTurns(step.turns).length);
    return step.lines.flatMap(({ look, text }) => {
      const turn = turns[at];
      // A half turn that closes a side and opens it again: it's about opening it.
      const half = (one: Turn | undefined, on: string) => (one?.quarters === 2 && one.face !== 'D'
        ? ([1, 3] as const).map((quarters): Turn => ({ face: one.face, quarters })).find((quarter) => crossWhole(applyTurn(on, quarter))) : undefined);
      const closing = half(turn, state);
      const a = new Look(way.slot, closing ? applyTurn(state, closing) : state);
      state = applyTurn(state, turn);
      const [next, afterNext] = [turns[at + 1], turns[at + 2]];
      const now = {
        a, b: new Look(way.slot, state), turn, next: half(next, state) ?? next, afterNext: next && (half(afterNext, applyTurn(state, next)) ?? afterNext), begin: closing ? a : begin,
      };
      at++;
      const found = CHECKS.flatMap(([pattern, check]) => {
        const said = pattern.exec(text);
        return said ? [check(now, ...said.slice(1))] : [];
      });
      const problems = [
        ...(found.length === 1 && found[0] ? [] : [found.length ? 'False' : 'Unknown']),
        ...(WRONG[look]?.(a) ? [] : [`Not so: ${look}`]),
        ...(words(text) > (LONG.test(text) ? 10 : 7) ? ['Too long'] : []),
        ...(text === before ? ['Twice'] : []),
        // Only when they go in.
        ...(/\bgap\b/.test(text) ? ['Gap'] : []),
      ];
      before = text;
      return problems.map((problem) => `${problem}: "${text}" ${way.held}, turn ${at}`);
    });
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
/** The 41 cases, with the top turned any way. */
const cases = SLOTS.flatMap((slot, i) => {
  const known = new Map<string, string[]>(pairCases().map(({ id }) => [id, []]));
  for (const state of everyPlace(i)) known.get(caseOf(state, slot)!)?.push(state);
  return [...known].map(([id, states]) => ({ id, slot, states }));
});
const best = (state: string, slot: Slot): Way => waysToSolve(state, slot, SOLVING_HOLD, 1)[0];
const recap = (way: Way) => recapOf(way.steps.map(({ key }) => key));

const cube = (held: string, hold = SOLVING_HOLD) => formatTurns(algTurns(held, hold));
const from = (held: string) => applyTurns(SOLVED, cube(held));
const lines = (state: string, slot: Slot) => best(state, slot).steps.flatMap(({ held, lines: told }) => told.map(({ look, text }, i) => `${held.split(' ')[i]}: ${look} ${text}`));

describe('what the coach says about each turn', () => {
  it('is true and short in all 41 cases, for every slot, however the top is turned', () => {
    expect(cases).toHaveLength(4 * 41);
    for (const { id, slot, states } of cases) for (const state of states) expect(wrong(state, best(state, slot)), id).toEqual([]);
  }, 20_000);

  it('is true with a piece in another slot, and for the other ways it knows', () => {
    for (const slot of [0, 1, 2, 3]) {
      for (const [i, state] of everyPlace(slot).entries()) {
        if (i % 3 === 0) expect(wrong(state, best(state, SLOTS[slot])), state).toEqual([]);
        if (i % 11 !== slot) continue;
        for (const way of waysToSolve(state, SLOTS[slot], rotateHold(SOLVING_HOLD, 'y', ((slot % 3) + 1) as 1))) expect(wrong(state, way), state).toEqual([]);
      }
    }
  }, 20_000);

  it('goes from what’s wrong to putting them in', () => {
    expect(lines(from(invertTurns("R U R' U2 R U' R'")), 'FL')).toEqual([
      'R: They’re apart. Hide the corner: now only the edge moves.',
      'U: Pair them up. Bring the edge where the corner comes up.',
      "R': Pair them up. The corner comes up beside its edge.",
      'U2: They’re a pair: put them in. They match. Slide them off the orange side.',
      'R: They’re a pair: put them in. Open orange: their slot comes up.',
      "U': They’re a pair: put them in. Slide them into their slot.",
      "R': They’re a pair: put them in. Close orange: the pair drops in.",
    ]);
    expect(lines(from(invertTurns("U R U R'")), 'FL').slice(0, 2)).toEqual([
      'U: Pair them up. Bring the corner above its slot.',
      'R: The edge is green on top. Open orange: the corner meets its edge.',
    ]);
  });

  it('says it all in one sentence for a whole step, too', () => {
    const [split] = best(from("R U' R' U2 R U' R' U' R U' R'"), 'FL').steps;
    expect(split.lines.some(({ look }) => look === 'They don’t match.')).toBe(true);
    expect(split.say).toMatch(/^They don’t match: hide the (corner|edge) to split them\.$/);
    for (const { slot, states: [state] } of cases) for (const { say } of best(state, slot).steps) expect(say).toMatch(/^[A-Z].*\.$/);
  });

  it('says why as well where there’s only one sentence for the step', () => {
    expect(best(from(invertTurns("U R U R'")), 'FL').steps[0].say).toBe('The edge is green on top, so open orange.');
    expect(best(from(invertTurns("R U' R'")), 'FL').steps[0].say).toBe('They match: just open orange.');
  });

  it('names what’s wrong with a pair in its own slot', () => {
    const first = (held: string) => lines(from(invertTurns(held)), 'FL')[0];
    expect(first("F' U F U' R U2 R' U2 R U' R'")).toMatch(/^\S+: Both are in, but wrong\. Lift both out\.$/);
  });

  it('says why the cube is turned', () => {
    expect(best(from("R' U R U R' U2 R B U B'"), 'BL').rotation).toEqual({ text: 'y', say: 'Turn the cube: blue to your right.' });
    for (const slot of [2, 3]) {
      for (const state of everyPlace(slot).filter((_, i) => i % 5 === 0)) {
        for (const { rotation, hold, turns, held } of waysToSolve(state, SLOTS[slot], SOLVING_HOLD)) {
          if (!rotation) continue;
          const [, colour, where] = /^Turn the cube: (\w+) (to your right|to your left|in front)\.$/.exec(rotation.say)!;
          expect(heldFace(SOLVING_HOLD, faceOf(colour))).toBe('B');
          expect(heldFace(hold, faceOf(colour))).toBe({ 'to your right': 'R', 'to your left': 'L', 'in front': 'F' }[where]);
          expect(turns, held).toContain(faceOf(colour));
        }
      }
    }
  });
});

describe('where the two pieces go', () => {
  /** What sits at a place, by the same sides in the same order, or null for another piece. */
  const isThere = (state: string, { piece, place }: PairGoal) => placeOf(state, piece) === place;
  it('is marked before every turn: where the step takes them, and then their slot, also while that is on top', () => {
    const count = { corner: 0, edge: 0, rode: 0 };
    for (const { slot, states } of cases) for (const state of states) {
      const way = best(state, slot);
      let now = state;
      const goals = pairGoals(slot, state, way.steps);
      way.steps.forEach((step, s) => {
        const turns = parseTurns(step.turns);
        turns.forEach((turn, i) => {
          const said = step.lines[i];
          const after = applyTurn(now, turn);
          const end = turns.slice(i).reduce(applyTurn, now);
          for (const goal of goals[s][i]) {
            count[goal.piece.length === 3 ? 'corner' : 'edge']++;
            if (goal.rides) { count.rode++; expect(goal.place).toContain(goal.rides); }
            // Where the piece is already, there's nothing to mark.
            expect(isThere(now, goal)).toBe(false);
            const place = goal.rides ? placeAfter(goal.place, turn.face === goal.rides ? turn : { face: goal.rides, quarters: 0 }) : goal.place;
            if (said.here) expect([goal.piece.length, isThere(after, goal)]).toEqual([said.here === 'corner' ? 3 : 2, true]);
            else if (step.idea !== 'insert' && !goal.rides) expect(isThere(end, goal), `${way.held}: ${said.text}`).toBe(true);
            // Sliding them in brings them right there, on top, and closing the side brings that down.
            if (said.text === 'Slide them into their slot.') expect([place.includes('D'), isThere(after, { ...goal, place })]).toEqual([true, true]);
            if (/drops in/.test(said.text)) expect([goal.place, isThere(after, goal)]).toEqual([goal.piece, true]);
          }
          if (/^(Slide them into|Close \w+: the pair drops|Open \w+: their slot)/.test(said.text)) expect(goals[s][i]).toHaveLength(2);
          if (/^(Bring|Move|Slide|First bring) the (corner|edge)/.test(said.text) && !said.text.includes('to hide it')) {
            expect(goals[s][i].map(({ piece }) => piece.length), `${way.held}: ${said.text}`).toContain(said.text.split(/the /)[1].startsWith('corner') ? 3 : 2);
          }
          now = after;
        });
      });
    }
    expect(Math.min(...Object.values(count))).toBeGreaterThan(100);
  }, 20_000);
});

describe('a whole pair in one breath', () => {
  it('has at most three things to remember', () => {
    for (const { id, slot, states } of cases) {
      for (const state of states) {
        const text = recap(best(state, slot));
        expect([id, text]).toEqual([id, expect.stringMatching(/^[A-Z].*put them in\.$/)]);
        expect(text.length, text).toBeLessThanOrEqual(60);
        // One of them goes down as the other comes up: that's one.
        expect(text.replace(/(edge|corner) down, (edge|corner) up/i, 'past').split(', ').length, text).toBeLessThanOrEqual(3);
      }
    }
  });

  it('is what someone would say', () => {
    const said = (held: string) => recap(best(from(invertTurns(held)), 'FL'));
    expect(said("R U R' U2 R U' R'")).toBe('Hide the corner, bring the edge to it, put them in.');
    expect(said("U R U R'")).toBe('Corner above its slot, put them in.');
    expect(said("U F' U F")).toBe('Already a pair: put them in.');
    expect(said("R U2 R' U R U' R'")).toBe('Hide the edge, slide the corner over it, put them in.');
    expect(said("R U' R' U R U' R'")).toBe('Edge down, corner up, slide it over the edge, put them in.');
  });
});

describe('one way for each case', () => {
  const isMatched = (id: string) => ['top-front/right-r', 'top-right/front-f'].includes(id);
  const plain = (way: Way) => way.held.split(' ').slice(way.held.startsWith('U') ? 1 : 0).join(' ');

  it('is the same however the top is turned', () => {
    // Those that already match just go in: there's nothing to learn by heart.
    for (const { id, slot, states } of cases.filter((one) => !isMatched(one.id))) {
      const all = states.map((state) => best(state, slot));
      expect([id, slot, new Set(all.map((way) => `${way.rotation?.text ?? ''} ${plain(way)}`)).size]).toEqual([id, slot, 1]);
      // Nobody has to open a second slot for it.
      for (const { turns } of all) expect(new Set(parseTurns(turns).map(({ face }) => face)).size).toBeLessThanOrEqual(3);
    }
  });

  it('costs almost nothing', () => {
    let [ours, easiest, count] = [0, 0, 0];
    for (const { slot, states } of cases) for (const state of states) {
      const ways = waysToSolve(state, slot, SOLVING_HOLD);
      ours += ways[0].count;
      easiest += ways.reduce((a, b) => (b.effort < a.effort - 1e-9 ? b : a)).count;
      count++;
    }
    expect((ours - easiest) / count).toBeLessThan(0.3);
  });

  it('is what good solvers do', () => {
    const at = (id: string) => plain(best(cases.find((one) => one.id === id && one.slot === 'FL')!.states[0], 'FL'));
    expect(at('in-right/top-r')).toBe("R U R' U' R U R'");
    expect(at('top-front/in-flipped')).toBe("R U R' U F' U' F");
    expect(at('top-right/in')).toBe("R U R' U2 R U R'");
    expect(at('top-right/left-r')).toBe("R U R' U R U R'");
  });

  it('never has the same side twice in a row', () => {
    for (const slot of [0, 1, 2, 3]) {
      for (const state of everyPlace(slot).filter((_, i) => i % 3 === 1)) {
        const { walk } = planFor('f2l:elsewhere', state, state, SOLVING_HOLD, {})!;
        const faces = walk.ideas.flatMap(({ turns }) => turns.flatMap(({ turns: made }) => made.map(({ face }) => face)));
        faces.forEach((face, i) => expect([face, state]).not.toEqual([faces[i - 1], state]));
        expect(walk.ideas.every(({ turns }) => turns.length === 1)).toBe(true);
      }
    }
  });
});
