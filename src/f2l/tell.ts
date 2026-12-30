import { COLOUR } from '../cube/hold';
import { type Face, type Turn, parseTurns } from '../cube/state';
import { type Idea, motion, onTop } from './explain';
import { MOVES, SLOTS, type Slot, type Spot, TOP, homeSpot, showsOnTop, together, touching, turnCode, whiteUp } from './pieces';
import { GOALS, type Piece, other, say, wrong } from './words';

/** What goes with one turn: what's wrong with the two pieces, or what's going on, and what it does with them. */
export interface TurnLine { look: string; text: string; /** This turn alone brings it to where the line says. */ here?: Piece }
/** A step as far as it matters here. */
interface Plain { idea: Idea; key: string; /** In cube names. */ turns: string }

const PIECES: readonly Piece[] = ['corner', 'edge'];
const isTop = ({ face }: Turn): boolean => face === 'D';
const which = (before: Spot, after: Spot, what: string) => PIECES.filter((piece) => motion(piece, before, after) === what);
const move = (spot: Spot, turn: Turn): Spot => MOVES[turnCode(turn)][spot];
/** One of the two, or null for both. */
const oneOf = (pieces: readonly Piece[]): Piece | null => (pieces.length === 1 ? pieces[0] : null);

/**
 * What every single turn of a way does, by what the two pieces really do: a line for each turn, and one for the
 * whole step. Whoever has only that one isn't told what's wrong, so it says so.
 */
export function tellSteps(slot: Slot, from: Spot, steps: readonly Plain[]): { say: string; lines: TurnLine[] }[] {
  const index = SLOTS.indexOf(slot);
  let spot = from;
  /** How far each side is from where it belongs. */
  const open = new Map<Face, number>();
  const all = steps.flatMap(({ turns }) => parseTurns(turns));
  let at = 0;
  return steps.map(({ idea, key, turns }) => {
    /** The turn the step is about: the one that opens a side, or else the one that brings them together. */
    let main = -1;
    /** Whoever only has the one sentence needs to know why as well. */
    let why = '';
    const start = spot;
    const lines = parseTurns(turns).map((turn, i): TurnLine => {
      const was = open.get(turn.face) ?? 0;
      const closes = closingIn(turn, was);
      // A half turn can close a side and open it again. The line is about opening it.
      const before = turn.quarters === 2 && closes ? move(spot, closes) : spot;
      const next = all[++at];
      spot = move(spot, turn);
      const look = lookFor(index, idea, key, before);
      if (isTop(turn)) {
        const isOpen = [...open.values()].some((quarters) => quarters);
        const shut = closingIn(next, open.get(next.face) ?? 0);
        const text = topTurn(index, key, before, spot, shut ?? next, isOpen, !!shut);
        const here = text === say.aboveSlot() ? 'corner' : PIECES.find((piece) => [say.intoPlace(piece), say.toPartner(piece)].includes(text));
        return { look, text, ...(here && { here }) };
      }
      open.set(turn.face, (was + turn.quarters) % 4);
      if (was && turn.quarters !== 2) {
        if (main < 0 && isNewMatch(index, before, spot)) main = i;
        return { look, text: closing(index, key, turn, start, before, spot) };
      }
      if (main < 0) main = i;
      const [top, side] = [key === 'rule' ? COLOUR[showsOnTop(index, before)!] : '', COLOUR[turn.face]];
      if (key === 'rule') why = say.rule(top, side);
      if (key === 'straight-in') why = say.straightIn(side);
      return { look: top ? say.onTop(top) : look, text: opening(index, key, turn, before, spot) };
    });
    const [, piece] = key.split('-');
    // When there's nothing to it but sliding them somewhere, that's it.
    return { say: why || (/^(clash|half|part)/.test(key) ? say.splitAlone(piece as Piece) : lines[key === 'clear' ? 0 : Math.max(0, main)].text), lines };
  });
}

/** What of this turn closes a side that's this far from where it belongs. */
const closingIn = ({ face }: Turn, was: number): Turn | null => (was ? { face, quarters: (4 - was) as Turn['quarters'] } : null);
const isNewMatch = (slot: number, before: Spot, after: Spot) => touching(slot, after) === 'match' && touching(slot, before) !== 'match';
/** White is up on a corner on top, and after this it's on the side. */
const tips = (slot: number, before: Spot, after: Spot) => whiteUp(slot, before) && onTop('corner', after) && !whiteUp(slot, after);

/** Only what's true of the cube just now. Once that's put right, it's what the step is for. */
function lookFor(slot: number, idea: Idea, key: string, spot: Spot): string {
  const [verb, what] = key.split('-');
  const isClash = touching(slot, spot) === 'clash';
  if (idea !== 'separate') return GOALS[idea];
  if (['tip', 'part'].includes(verb) || key === 'park-white') return whiteUp(slot, spot) ? wrong.white : GOALS.separate;
  if (['clash', 'half'].includes(verb)) return isClash ? wrong.clash : GOALS.separate;
  if (verb === 'tuck') return isClash ? wrong.clash : wrong.apart;
  if (verb !== 'lift') return GOALS.separate;
  if (what === 'corner' || what === 'edge') return onTop(what, spot) ? GOALS.separate : wrong[what];
  if (PIECES.some((piece) => onTop(piece, spot))) return GOALS.separate;
  return ['lift-both', 'lift-block'].includes(key) ? wrong.elsewhere : wrong.turned;
}

/** `next` closes the side that's open, or opens one. */
function topTurn(slot: number, key: string, before: Spot, after: Spot, next: Turn, isOpen: boolean, nextCloses: boolean): string {
  const moved = which(before, after, 'swing');
  const one = oneOf(moved);
  const side = COLOUR[next.face];
  const then = move(after, next);
  /** What the next turn would do without this one. */
  const straight = move(before, next);
  const [hides, swings] = [which(after, then, 'tuck').filter((piece) => moved.includes(piece)), motion('corner', after, then) === 'swing' && moved.includes('corner')];
  if (then === homeSpot(slot)) return say.slideIn();
  if (one && isNewMatch(slot, before, after)) return say.toPartner(one);
  if (key === 'rule') return say.aboveSlot();
  if (!isOpen && together(slot, after)) return say.offSide(side);
  if (tips(slot, after, then) && swings) return say.ontoSide(side);
  if (hides.length === 1) return nextCloses ? say.overSlot(hides[0]) : say.toHide(hides[0], side);
  if (one && onTop(other(one), after) !== onTop(other(one), then)) {
    if (isOpen) return isNewMatch(slot, after, then) ? say.toMeet(one) : which(before, straight, 'tuck').includes(one) ? say.aside(one) : /^(clash|half|part)/.test(key) ? say.away(one) : say.across(one);
    return motion(one, before, straight) === 'still' ? say.intoPlace(one) : say.outOfTheWay(one);
  }
  if (isOpen && swings && isNewMatch(slot, after, then)) return say.toSide(side);
  if (isOpen && which(before, straight, 'tuck').length) return say.aside(one);
  if (isOpen && !whiteUp(slot, after) && whiteUp(slot, straight)) return say.whiteStays();
  if (swings) return say.toSide(side);
  return !isOpen && (one ? motion(one, before, straight) !== 'still' : straight !== before) ? say.outOfTheWay(one) : one ? (isOpen ? say.across(one) : say.intoPlace(one)) : say.lineUp();
}

function opening(slot: number, key: string, { face }: Turn, before: Spot, after: Spot): string {
  const side = COLOUR[face];
  const [verb, , how] = key.split('-');
  const [up, down] = [which(before, after, 'lift'), which(before, after, 'tuck')];
  if (key === 'rule') return say.meets(side);
  if (['straight-in', 'clear'].includes(key)) return say.slotUp(side);
  if (tips(slot, before, after)) return touching(slot, after) === 'match' ? say.tipTogether() : say.tips(up.length ? 'comes up' : down.length ? 'hides' : null);
  if (up.length === 2) return say.liftBoth(touching(slot, after) === 'match');
  if (up.length && down.length) return say.trade(up[0]);
  if (up.length) {
    const [piece] = up;
    if (key === 'keep-open') return say.keepOpen(piece);
    if (isNewMatch(slot, before, after)) return say.beside(piece);
    if (verb === 'also') return say.liftToo(piece);
    return say.lift(piece, how === 'turned' ? (piece === 'corner' ? 'twisted' : 'flipped') : how === 'alone' || how === 'back' ? 'back' : null);
  }
  if (!down.length) return say.openFirst(side);
  const [piece] = down;
  return verb === 'tuck' ? say.hide(piece) : ['clash', 'half', 'part'].includes(verb) ? say.split(piece) : say.hides(piece);
}

/** `start` is where the two were when the step began. */
function closing(slot: number, key: string, { face }: Turn, start: Spot, before: Spot, after: Spot): string {
  const side = COLOUR[face];
  const [up, down] = [which(before, after, 'lift'), which(before, after, 'tuck')];
  if (after === homeSpot(slot)) return key === 'just-close' ? say.justClose(side) : say.home(side);
  if (tips(slot, before, after)) return say.tips(up.length ? 'comes up' : down.length ? 'hides' : null);
  if (down.length) return up.length ? say.trade(up[0]) : say.goesIn(oneOf(down));
  if (up.length === 1 && isNewMatch(slot, before, after)) return say.beside(up[0]);
  if (up.length === 1 && touching(slot, after) === 'match') return say.withCorner();
  if (up.length === 1 && !onTop(up[0], start)) return say.liftToo(up[0]);
  if (up.length) return say.backUp(oneOf(up));
  if (isNewMatch(slot, before, after)) return say.swings(true);
  const stays = PIECES.filter((piece) => onTop(piece, after));
  return say.close(side, stays.length === 2 ? 'they' : stays[0] ?? null);
}
