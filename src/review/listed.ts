import { SOLVING_HOLD, readAlg } from '../cube/hold';
import type { Turn } from '../cube/state';
import { matchAlg } from '../lastlayer';
import type { Span } from './split';

/** Yellow is up for the whole last layer, so this is the top. */
const top = ({ face }: Turn) => face === 'D';
const quartersOf = (turns: readonly Turn[]) => turns.reduce((sum, { quarters }) => sum + (quarters === 2 ? 2 : 1), 0);

/**
 * Two opposite sides one after the other, with the middle of the cube going round: that's a slice made slowly (M), or a
 * side and then a wide turn (F' f), and nothing the cube reports tells the two apart. Where a look was done by a listed
 * algorithm, the list does: for each quarter turn of such a look, whether it's the first half of a slice there. Turns
 * of looks that are no listed algorithm, or have turns the algorithm hasn't, aren't in it.
 */
export function slicesListed(turns: readonly Turn[], looks: readonly Span[]): Map<number, boolean> {
  const listed = new Map<number, boolean>();
  for (const { from, to } of looks) {
    const made = turns.slice(from, to);
    const match = matchAlg(made);
    if (!match) continue;
    let [first, last] = [0, made.length];
    while (first < last && top(made[first])) first++;
    while (last > first && top(made[last - 1])) last--;
    // Lining up the top before and after isn't the algorithm, in the list or in the hands.
    const steps = readAlg(match.alg.text, SOLVING_HOLD).filter((step) => step.turns.length);
    const lone = (step: (typeof steps)[number]) => step.turns.length === 1 && top(step.turns[0]);
    while (steps.length && lone(steps[0])) steps.shift();
    while (steps.length && lone(steps[steps.length - 1])) steps.pop();
    if (steps.reduce((sum, step) => sum + quartersOf(step.turns), 0) !== last - first) continue;
    let at = from + first;
    for (const step of steps) {
      const count = quartersOf(step.turns);
      for (let k = 0; k < count; k++) listed.set(at + k, step.turns.length > 1 && k % 2 === 0);
      at += count;
    }
  }
  return listed;
}
