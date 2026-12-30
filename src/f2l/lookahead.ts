import type { Hold } from '../cube/hold';
import { applyTurns, parseTurns } from '../cube/state';
import { type FirstChoice, chooseNext } from './choose';
import { MOVES, type Slot, cornerCode, crossDone, edgeCode, readSpots, slotIndex, turnCode } from './pieces';
import { cornerWords, edgeWords, readPair, upright } from './read';
import type { Way } from './ways';

/** One of the next pair's two pieces. */
export interface NextPiece {
  /** "on top, back left", as held once the pair is in. */
  where: string;
  /** Its letters in the state before the pair, and after it. */
  before: number[];
  after: number[];
  /** It doesn't move at all while the pair goes in, so it's the one to spot first. */
  still: boolean;
}

export interface NextLook {
  slot: Slot;
  name: string;
  /** The cube once the pair is in. */
  state: string;
  hold: Hold;
  corner: NextPiece;
  edge: NextPiece;
  /** Which piece to ask about first. */
  first: 'corner' | 'edge';
  ask: string;
  answer: string;
  /** What to do then, and why. */
  choice: FirstChoice;
}

/**
 * Where the next pair will be once this one is in, so a trainer can ask before showing.
 * `next` is the pair to look for; if it's left out, it's the best one to do. Null when the
 * cross isn't done afterwards, or no pair is left.
 */
export function whereNext(state: string, way: Pick<Way, 'turns' | 'hold'>, next?: Slot): NextLook | null {
  const after = applyTurns(state, way.turns);
  const hold = upright(way.hold);
  const choice = chooseNext(after, hold);
  if (!choice || !crossDone(state)) return null;
  const slot = next ?? choice.slot;
  const index = slotIndex(slot);
  const [before, then] = [readSpots(state), readSpots(after)];
  if (readPair(then, index).status === 'solved') return null;

  const path = [before[index]];
  for (const turn of parseTurns(way.turns)) path.push(MOVES[turnCode(turn)][path.at(-1)!]);
  const [was, is] = [readPair(before, index), readPair(then, index)];
  const corner: NextPiece = {
    where: cornerWords(then[index], hold), before: was.corner.facelets, after: is.corner.facelets,
    still: path.every((spot) => cornerCode(spot) === cornerCode(path[0])),
  };
  const edge: NextPiece = {
    where: edgeWords(then[index], hold), before: was.edge.facelets, after: is.edge.facelets,
    still: path.every((spot) => edgeCode(spot) === edgeCode(path[0])),
  };
  // The edge matters most, because its colours say which side to open.
  const first = corner.still && !edge.still ? 'corner' : 'edge';
  const second = first === 'edge' ? 'corner' : 'edge';
  const pieces = { corner, edge };
  const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
  return {
    slot, name: is.name, state: after, hold, corner, edge, first, choice,
    ask: `Where’s the ${is.name} ${first} now?`,
    answer: corner.where === edge.where ? `${capital(edge.where)}, with its ${second}.`
      : `${capital(pieces[first].where)}. Its ${second}’s ${pieces[second].where}.`,
  };
}
