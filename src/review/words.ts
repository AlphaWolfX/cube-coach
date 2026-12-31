import { pairName } from '../f2l';
import { type CaseId, caseOf, trackName } from '../lastlayer';
import { pairSlot } from './cases';
import type { Mistake } from './mistakes';
import type { Takeaway, Topic, Words } from './takeaway';

/** Seconds, cut like every time on screen, so that all of them say the same. */
export const seconds = (ms: number): string => `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;

/** Less than this is no real change. */
const REAL_CHANGE_MS = 2_000;

/** Only good news is worth comparing: how this went the `last` time it was what a solve was about. */
export const compared = ({ say, short }: Words, cost: number, last: Takeaway | null): string =>
  (short && last && last.cost - cost >= REAL_CHANGE_MS ? `${seconds(cost)} ${short}, ${seconds(last.cost).replace(' s', '')} last time.` : say);

/**
 * One sentence of a takeaway that was kept when they were still two, what happened and what to do about it: what to do,
 * unless what happened is all there is to it.
 */
export function oneSentence(text: string, topic: Topic): string {
  const [first, second] = text.split(/(?<=\.) (?=[A-Z])/);
  return !second || WHAT_HAPPENED.has(topic) || second.startsWith('Last time') ? first : second;
}
const WHAT_HAPPENED: ReadonlySet<Topic> = new Set(['mistake', 'unfinished', 'cross-turns', 'long-pair', 'pll-two-looks']);

/** A pair that took long to find. `nth`: which pair it was, counted from one. It could have been found while the step before it ended. */
export const lookWords = (nth: number): string => (nth > 1 ? `Find pair ${nth} while pair ${nth - 1} goes in.` : 'Find pair 1 during the cross.');

/** An OLL in two looks: the first, and the second. */
export const ollLookWords = (look: number): string => (look ? 'Watch the corners while you finish the edges.' : 'Watch yellow as the last pair goes in.');

/** For a last-layer case where the app showed the turns. One without a name is told by its shape. */
export function helpWords(id: CaseId): string {
  const { name, shape, step } = caseOf(id);
  const lower = (text: string) => text.replace(/^[A-Z](?=[a-z]+ )/, (letter) => letter.toLowerCase());
  const which = step === 'pll' ? `the ${name} perm` : name === id ? `the ${shape.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())} shape` : lower(name);
  return `Practice ${which} while it’s fresh.`;
}

export const typed = (turns: string) => turns.replaceAll("'", '′');

/** What a mistake was. What it cost is the time beside it. */
export function mistakeWords({ mistake: { during, alg, redone: { cross, pairs } } }: { mistake: Mistake }): string {
  const isPair = during === 'pair' && !cross && pairs.length > 0;
  const name = alg ? trackName(alg.id) : during.toUpperCase();
  return isPair ? (pairs.length > 1 ? `${pairs.length} pairs came out.` : `The ${pairName(pairSlot(pairs[0]))} pair came out.`)
    : during === 'pair' ? 'The cross came apart.'
      : alg?.turned && alg.should ? `${typed(alg.should)} here, not ${typed(alg.turned)}.` : `${name[0].toUpperCase()}${name.slice(1)} went wrong.`;
}
