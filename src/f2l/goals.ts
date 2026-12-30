import { type Turn, applyTurn, parseTurns, placeAfter, placeOf } from '../cube/state';
import type { Slot } from './pieces';
import type { Step } from './ways';
import type { Piece } from './words';

/** Where one of the two goes, just before a turn. Both are written with the same sides first, so it says which way round as well. */
export interface PairGoal {
  piece: string;
  place: string;
  /** The slot goes along when its side is opened. */
  rides?: Turn['face'];
}

/**
 * For every turn of a way, by its steps, where the two pieces will be: once the step is done, as long as it only sets
 * them up, and then in their slot. That's marked where it is just then, which is on top while its side is open.
 */
export function pairGoals(slot: Slot, start: string, steps: readonly Pick<Step, 'idea' | 'turns' | 'lines'>[]): PairGoal[][][] {
  const pieces: Record<Piece, string> = { corner: `U${slot}`, edge: slot };
  const turns = steps.map((step) => parseTurns(step.turns));
  const states = turns.flat().reduce((all, turn) => [...all, applyTurn(all.at(-1)!, turn)], [start]);
  let from = 0;
  return steps.map(({ idea, lines }, s) => {
    const [first, own] = [from, turns[s]];
    from += own.length;
    // All that's left is one thing: getting them in.
    const end = idea === 'insert' ? states.length - 1 : from;
    const way = turns.flat().slice(first, end);
    const isMoved = (piece: string, i: number) => placeOf(states[first + i], piece) !== placeOf(states[first + i + 1], piece);
    return lines.map(({ text, here }, i) => (['corner', 'edge'] as const).flatMap((which): PairGoal[] => {
      const piece = pieces[which];
      if (here) return here === which ? [{ piece, place: placeOf(states[first + i + 1], piece) }] : [];
      const isMeant = idea !== 'separate' || text.includes(which) || own.some(({ face }, k) => face !== 'D' && isMoved(piece, k));
      if (!isMeant) return [];
      // Back from the end: a side that turns without the piece takes the place along instead. The slot is always the same one, wherever it is.
      let [place, rides]: [string, PairGoal['rides']] = [placeOf(states[end], piece), undefined];
      for (let k = way.length - 1; k >= i; k--) {
        const { face, quarters } = way[k];
        if (face === 'D' || !place.includes(face) || (isMoved(piece, k) && (idea !== 'insert' || k === i))) continue;
        [place, rides] = [placeAfter(place, { face, quarters: 4 - quarters }), face];
      }
      return place === placeOf(states[first + i], piece) ? [] : [{ piece, place, ...(rides && { rides }) }];
    }));
  });
}
