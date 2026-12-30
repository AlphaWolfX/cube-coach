import { COLOUR } from '../cube/hold';
import {
  MOVES, SLOTS, type Spot, type TurnCode, cornerCode, cornerSlot, edgeCode, edgePlace, edgeSlot, homeSpot,
  matchingSides, pairName, showsOnTop, together, touching, turnOf, whiteUp,
} from './pieces';
import type { Insert, Part } from './search';
import { type Piece, other, say } from './words';

/** The three ideas every pair is made of: get one out of the other's way, bring them together, put them in. */
export type Idea = 'separate' | 'pair' | 'insert';

export interface StepPlan {
  idea: Idea;
  turns: TurnCode[];
  say: string;
  /** The same for the same idea on any pair and any side, so a learned sentence can be dropped. */
  key: string;
}

/** What one opening or closing turn does to a piece. */
type Motion = 'lift' | 'tuck' | 'swing' | 'still';
/** An idea, its key and its sentence. */
type Line = [idea: Idea, key: string, say: string];

const PIECES: readonly Piece[] = ['corner', 'edge'];
export const onTop = (piece: Piece, spot: Spot): boolean => (piece === 'corner' ? cornerSlot(spot) < 0 : edgePlace(spot) >= 4 && edgeSlot(spot) < 0);
const codeOf = (piece: Piece, spot: Spot): number => (piece === 'corner' ? cornerCode(spot) : edgeCode(spot));
const inSlot = (piece: Piece, spot: Spot): number => (piece === 'corner' ? cornerSlot(spot) : edgeSlot(spot));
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
  const side = COLOUR[turnOf(insert.open).face];
  const second: Piece = inSlot('corner', from) === inner.slot ? 'corner' : 'edge';
  const to = insert.to[from];
  const step = (turns: (TurnCode | null)[], [idea, key, text]: Line): StepPlan =>
    ({ idea, turns: turns.filter((turn) => turn !== null), say: text, key });
  const first = step([insert.open], ['separate', 'keep-open', say.keepOpen(side, other(second))]);
  const out = [before, ...inner.turns];
  const closing = [insert.top, insert.close];

  if (!joinsInside(slot, from, insert)) {
    return { to, steps: [first, step([...out, ...closing], together(slot, to)
      ? ['pair', 'also-close', say.alsoClose(second, side)] : ['separate', 'also-out', say.alsoOut(second)])] };
  }
  const already = touching(slot, after(MOVES[insert.open][from], before)) === 'match';
  const meet = (closes: boolean): Line => (already
    ? ['pair', 'also-together', say.alsoTogether(second, closes)] : ['pair', 'also-meet', say.alsoMeet(second, closes)]);
  if (last) {
    return { to, steps: [first, step(out, meet(false)),
      step(closing, insert.top === null ? ['insert', 'just-close', say.justClose()] : ['insert', 'close', say.close()])] };
  }
  // Closing straight away might take them back down.
  const slides = !together(slot, MOVES[insert.close][inner.to[after(MOVES[insert.open][from], before)]]);
  return { to, steps: slides ? [first, step(out, meet(false)), step(closing, ['pair', 'slide-away', say.slideAway()])]
    : [first, step([...out, ...closing], meet(true))] };
}

/** Splits one insert into the steps worth a sentence each. `parked` was put in a slot by an earlier step. */
function explainPart(slot: number, from: Spot, part: Part, rest: readonly Part[], towardsYou: boolean, parked: Piece | null): Told {
  const { before, insert } = part;
  if (insert.inside) return explainNested(slot, from, insert, !rest.length);
  const lined = after(from, before);
  const opened = MOVES[insert.open][lined];
  const turned = after(opened, insert.top);
  const to = insert.to[lined];
  const opening = [...(before === null ? [] : [before]), insert.open];
  const closing = insert.turns.slice(1);
  const side = COLOUR[turnOf(insert.open).face];
  /** Named only when it isn't the pair's own. */
  const elsewhere = insert.slot === slot ? null : pairName(SLOTS[insert.slot]);
  const step = (turns: TurnCode[], [idea, key, text]: Line): StepPlan => ({ idea, turns, say: text, key });
  const two = (first: Line, second: Line): Told => ({ steps: [step(opening, first), step(closing, second)], to });
  const one = (key: string, text: string): Told => ({ steps: [step([...opening, ...closing], ['separate', key, text])], to });

  if (!rest.length) {
    const close: Line = ['insert', 'close', say.close()];
    if (!together(slot, from)) return two(['pair', 'rule', say.rule(side, before !== null)], close);
    return before === null
      ? two(['insert', 'straight-in', say.straightIn(side, towardsYou)], close)
      : two(['insert', 'clear', say.clear(side)], close);
  }

  const corner = motion('corner', lined, opened);
  const edge = motion('edge', lined, opened);
  const tipped = whiteUp(slot, from) && !whiteUp(slot, to);

  if (together(slot, to)) {
    const joined = touching(slot, opened) === 'match';
    const cornerLater = motion('corner', turned, to);
    const edgeLater = motion('edge', turned, to);
    const meet: Line = joined ? ['pair', 'slide-away', say.slideAway()]
      : touching(slot, turned) === 'match' ? ['pair', 'slide-over', say.slideOver()]
        : cornerLater === 'lift' ? ['pair', 'corner-rises', say.rise('corner')]
          : edgeLater === 'lift' ? ['pair', 'edge-rises', say.rise('edge')]
            : ['pair', 'corner-swings', say.swing()];
    if (corner === 'lift' && edge === 'lift') return two(['separate', 'lift-block', say.liftBlock(pairName(SLOTS[insert.slot]))], meet);
    if (joined && touching(slot, from) === 'match') return two(['pair', 'tip-block', say.tipBlock(side)], meet);
    if (joined && edge === 'lift') return two(['pair', 'tip-to-edge', say.tipToEdge(side)], meet);
    if (joined) return two(['pair', 'lift-to-edge', elsewhere ? say.liftToEdgeFrom(side, elsewhere) : say.liftToEdge(side)], meet);
    return two(hide(), meet);
  }

  const [parking] = parks(from, to);
  // A parked piece only matters if white wasn't the reason for the step.
  if (parking === 'corner') {
    return parkReason(slot, 'corner', from, comesOut('corner', to, rest)!) ? one('park-white', say.parkWhite()) : one('park-corner', say.park('corner'));
  }
  if (parking === 'edge' && !tipped) {
    return parkReason(slot, 'edge', from, comesOut('edge', to, rest)!) ? one('park-flip', say.parkFlip()) : one('park-edge', say.park('edge'));
  }
  if (corner === 'lift' && edge === 'lift') {
    if (elsewhere) return one('lift-both', say.liftBoth(elsewhere));
    const [wrong, ...more] = PIECES.filter((piece) => codeOf(piece, from) !== codeOf(piece, homeSpot(slot)));
    return more.length ? one('lift-both-turned', say.liftWrong(null)) : one(`lift-both-${wrong}`, say.liftWrong(wrong));
  }
  if (corner === 'lift') return one(...lift('corner'));
  if (edge === 'lift') return tipped ? one('tip-and-lift', say.tipAndLift(side, before !== null)) : one(...lift('edge'));
  if (tipped) return one('tip', say.tip(side, before !== null));
  const down: Piece | null = edge === 'tuck' ? 'edge' : corner === 'tuck' ? 'corner' : null;
  if (!down) return one('swing-first', say.swingFirst());
  if (touching(slot, from) !== 'clash') return one(`tuck-${down}`, say.tuck(down));
  const sees = whiteUp(slot, from) ? 'white' : matchingSides(slot, from) ? 'one' : 'none';
  return one(`${{ white: 'part', one: 'half', none: 'clash' }[sees]}-${down}`, say.clash(down, sees));

  /** Getting one piece out of the other's way, when they come together straight after. */
  function hide(): Line {
    if (corner === 'lift' && edge === 'tuck') return ['separate', 'lift-corner-past', say.liftPast('corner', side, before !== null)];
    if (edge === 'lift' && corner === 'tuck') return ['separate', 'lift-edge-past', say.liftPast('edge', side, before !== null)];
    if (corner === 'lift') return ['separate', ...lift('corner')];
    if (edge === 'lift') return ['separate', ...lift('edge')];
    const tucked: Piece = edge === 'tuck' ? 'edge' : 'corner';
    return ['separate', `tuck-${tucked}`, say.tuck(tucked)];
  }

  function lift(piece: Piece): [string, string] {
    const set = before !== null;
    if (piece === parked) return [`lift-${piece}-back`, say.liftBack(piece)];
    if (elsewhere) return [`lift-${piece}-from`, say.liftFrom(piece, elsewhere, set)];
    const right = codeOf(piece, from) === codeOf(piece, homeSpot(slot));
    return right ? [`lift-${piece}-alone`, say.liftAlone(piece, set)] : [`lift-${piece}-turned`, say.liftTurned(piece, set)];
  }
}

/** A way as a few steps, in order. Turns that join up between two steps are left as they are. */
export function explain(slot: number, from: Spot, parts: readonly Part[], isTowardsYou: (insert: Insert) => boolean): StepPlan[] {
  let at = from;
  let parked: Piece | null = null;
  return parts.flatMap((part, i) => {
    const { steps, to } = explainPart(slot, at, part, parts.slice(i + 1), isTowardsYou(part.insert), parked);
    parked = parks(at, to)[0] ?? (parked && !onTop(parked, to) ? parked : null);
    at = to;
    return steps;
  });
}
