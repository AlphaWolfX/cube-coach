import {
  MOVES, type Spot, type TurnCode, cornerCode, cornerSlot, edgeCode, edgePlace, edgeSlot, homeSpot, matchingSides, showsOnTop, together,
  touching, whiteUp,
} from './pieces';
import type { Insert, Part } from './search';
import type { Piece } from './words';

/** The three ideas every pair is made of: get one out of the other's way, bring them together, put them in. */
export type Idea = 'separate' | 'pair' | 'insert';

export interface StepPlan {
  idea: Idea;
  turns: TurnCode[];
  /** What's done, the same on any pair and any side. The words come from it. */
  key: string;
}

/** What one opening or closing turn does to a piece. */
type Motion = 'lift' | 'tuck' | 'swing' | 'still';
type Line = [idea: Idea, key: string];

const PIECES: readonly Piece[] = ['corner', 'edge'];
export const onTop = (piece: Piece, spot: Spot): boolean => (piece === 'corner' ? cornerSlot(spot) < 0 : edgePlace(spot) >= 4 && edgeSlot(spot) < 0);
const codeOf = (piece: Piece, spot: Spot): number => (piece === 'corner' ? cornerCode(spot) : edgeCode(spot));
const after = (spot: Spot, turn: TurnCode | null): Spot => (turn === null ? spot : MOVES[turn][spot]);

export function motion(piece: Piece, before: Spot, then: Spot): Motion {
  if (codeOf(piece, before) === codeOf(piece, then)) return 'still';
  if (!onTop(piece, before)) return onTop(piece, then) ? 'lift' : 'still';
  return onTop(piece, then) ? 'swing' : 'tuck';
}

const partEnd = (from: Spot, { before, insert }: Part): Spot => insert.to[after(from, before)];

/** The piece this part puts in a slot for a while, though it was on top. */
const parks = (from: Spot, to: Spot): Piece[] => PIECES.filter((piece) => onTop(piece, from) && !onTop(piece, to));

/** How often a way puts a piece in a slot only to take it out again. */
export function parkings(from: Spot, parts: readonly Part[]): number {
  let at = from;
  return parts.slice(0, -1).reduce((sum, part) => {
    const to = partEnd(at, part);
    const parked = parks(at, to).length;
    at = to;
    return sum + parked;
  }, 0);
}

/**
 * True when every step of a way has a point that can be put in a sentence. The few that
 * don't are never the best way, so they aren't offered.
 */
export function makesSense(slot: number, from: Spot, parts: readonly Part[]): boolean {
  let at = from;
  return parts.every((part, i) => {
    const [start, to] = [at, partEnd(at, part)];
    at = to;
    const { before, insert } = part;
    const last = i === parts.length - 1;
    if (insert.inside) {
      // The pair goes into the slot that's opened first, and it doesn't come apart once it's out.
      if (last) return insert.slot === slot;
      return parks(start, to).length === 0 && (together(slot, to) || !joinsInside(slot, start, insert));
    }
    if (last || together(slot, to)) return true;
    const parked = parks(start, to);
    if (parked.length) {
      const back = comesOut(parked[0], to, parts.slice(i + 1));
      return parked.length === 1 && back !== null
        && (parkReason(slot, parked[0], start, back) !== null || parts[i + 1].before !== null);
    }
    // Both on top, then turned about without either going down or white being tipped.
    const lined = after(start, before);
    const opened = MOVES[insert.open][lined];
    return PIECES.some((piece) => !onTop(piece, start) || !onTop(piece, opened)) || (whiteUp(slot, start) && !whiteUp(slot, to));
  });
}

/** Where the pair is once a parked piece is back on top. */
function comesOut(piece: Piece, from: Spot, rest: readonly Part[]): Spot | null {
  let at = from;
  for (const part of rest) {
    at = partEnd(at, part);
    if (onTop(piece, at)) return at;
  }
  return null;
}

/** Going in and out turned the piece the right way: white to the side, or the edge over. */
function parkReason(slot: number, piece: Piece, from: Spot, back: Spot): 'white' | 'flip' | null {
  if (piece === 'corner') return whiteUp(slot, from) && !whiteUp(slot, back) ? 'white' : null;
  return showsOnTop(slot, from) === showsOnTop(slot, back) ? null : 'flip';
}

/** Do the two match by the time the inner slot is closed again? */
const joinsInside = (slot: number, from: Spot, { open, inside }: Insert): boolean =>
  touching(slot, inside!.insert.to[after(MOVES[open][from], inside!.before)]) === 'match';

interface Told { steps: StepPlan[]; to: Spot }

/** One slot stays open while the other piece comes out of its own. */
function explainNested(slot: number, from: Spot, insert: Insert, last: boolean): Told {
  const { before, insert: inner } = insert.inside!;
  const to = insert.to[from];
  const step = (turns: (TurnCode | null)[], [idea, key]: Line): StepPlan => ({ idea, turns: turns.filter((turn) => turn !== null), key });
  const first = step([insert.open], ['separate', 'keep-open']);
  const out = [before, ...inner.turns];
  const closing = [insert.top, insert.close];

  if (!joinsInside(slot, from, insert)) {
    return { to, steps: [first, step([...out, ...closing], together(slot, to) ? ['pair', 'also-close'] : ['separate', 'also-out'])] };
  }
  const meet: Line = ['pair', touching(slot, after(MOVES[insert.open][from], before)) === 'match' ? 'also-together' : 'also-meet'];
  if (last) return { to, steps: [first, step(out, meet), step(closing, ['insert', insert.top === null ? 'just-close' : 'close'])] };
  // Closing straight away might take them back down.
  const slides = !together(slot, MOVES[insert.close][inner.to[after(MOVES[insert.open][from], before)]]);
  return { to, steps: slides ? [first, step(out, meet), step(closing, ['pair', 'slide-away'])] : [first, step([...out, ...closing], meet)] };
}

/** Splits one insert into its steps. `parked` was put in a slot by an earlier one. */
function explainPart(slot: number, from: Spot, part: Part, rest: readonly Part[], parked: Piece | null): Told {
  const { before, insert } = part;
  if (insert.inside) return explainNested(slot, from, insert, !rest.length);
  const lined = after(from, before);
  const opened = MOVES[insert.open][lined];
  const turned = after(opened, insert.top);
  const to = insert.to[lined];
  const opening = [...(before === null ? [] : [before]), insert.open];
  const closing = insert.turns.slice(1);
  const isElsewhere = insert.slot !== slot;
  const step = (turns: TurnCode[], [idea, key]: Line): StepPlan => ({ idea, turns, key });
  const two = (first: Line, second: Line): Told => ({ steps: [step(opening, first), step(closing, second)], to });
  const one = (key: string): Told => ({ steps: [step([...opening, ...closing], ['separate', key])], to });

  if (!rest.length) return two(!together(slot, from) ? ['pair', 'rule'] : ['insert', before === null ? 'straight-in' : 'clear'], ['insert', 'close']);

  const corner = motion('corner', lined, opened);
  const edge = motion('edge', lined, opened);
  const tipped = whiteUp(slot, from) && !whiteUp(slot, to);

  if (together(slot, to)) {
    const joined = touching(slot, opened) === 'match';
    const meet: Line = ['pair', joined ? 'slide-away' : touching(slot, turned) === 'match' ? 'slide-over'
      : motion('corner', turned, to) === 'lift' ? 'corner-rises' : motion('edge', turned, to) === 'lift' ? 'edge-rises' : 'corner-swings'];
    if (corner === 'lift' && edge === 'lift') return two(['separate', 'lift-block'], meet);
    return two(!joined ? ['separate', hide()] : ['pair', touching(slot, from) === 'match' ? 'tip-block' : edge === 'lift' ? 'tip-to-edge' : 'lift-to-edge'], meet);
  }

  const [parking] = parks(from, to);
  // A parked piece only matters if white wasn't the reason for the step.
  if (parking === 'corner') return one(parkReason(slot, 'corner', from, comesOut('corner', to, rest)!) ? 'park-white' : 'park-corner');
  if (parking === 'edge' && !tipped) return one(parkReason(slot, 'edge', from, comesOut('edge', to, rest)!) ? 'park-flip' : 'park-edge');
  if (corner === 'lift' && edge === 'lift') {
    if (isElsewhere) return one('lift-both');
    const [wrong, ...more] = PIECES.filter((piece) => codeOf(piece, from) !== codeOf(piece, homeSpot(slot)));
    return one(more.length ? 'lift-both-turned' : `lift-both-${wrong}`);
  }
  if (corner === 'lift') return one(lift('corner'));
  if (edge === 'lift') return one(tipped ? 'tip-and-lift' : lift('edge'));
  if (tipped) return one('tip');
  const down: Piece | null = edge === 'tuck' ? 'edge' : corner === 'tuck' ? 'corner' : null;
  if (!down) return one('swing-first');
  if (touching(slot, from) !== 'clash') return one(`tuck-${down}`);
  return one(`${whiteUp(slot, from) ? 'part' : matchingSides(slot, from) ? 'half' : 'clash'}-${down}`);

  /** Getting one piece out of the other's way, when they come together straight after. */
  function hide(): string {
    if (corner === 'lift') return edge === 'tuck' ? 'lift-corner-past' : lift('corner');
    if (edge === 'lift') return corner === 'tuck' ? 'lift-edge-past' : lift('edge');
    return `tuck-${edge === 'tuck' ? 'edge' : 'corner'}`;
  }

  function lift(piece: Piece): string {
    if (piece === parked) return `lift-${piece}-back`;
    return `lift-${piece}-${isElsewhere ? 'from' : codeOf(piece, from) === codeOf(piece, homeSpot(slot)) ? 'alone' : 'turned'}`;
  }
}

/** A way as a few steps, in order. Turns that join up between two steps are left as they are. */
export function explain(slot: number, from: Spot, parts: readonly Part[]): StepPlan[] {
  let at = from;
  let parked: Piece | null = null;
  return parts.flatMap((part, i) => {
    const { steps, to } = explainPart(slot, at, part, parts.slice(i + 1), parked);
    parked = parks(at, to)[0] ?? (parked && !onTop(parked, to) ? parked : null);
    at = to;
    return steps;
  });
}
