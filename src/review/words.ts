import { pairName } from '../f2l';
import { type CaseId, caseOf, trackName } from '../lastlayer';
import { pairSlot } from './cases';
import type { Mistake } from './mistakes';
import type { StepReview } from './review';
import type { Takeaway, Words } from './takeaway';

/** Seconds, cut like every time on screen, so that all of them say the same. */
export const seconds = (ms: number): string => `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;

/** Less than this is no real change. */
const REAL_CHANGE_MS = 2_000;

/** Only good news is worth comparing: how this went the `last` time it was what a solve was about. */
export const compared = ({ say, short }: Words, cost: number, last: Takeaway | null): string =>
  (short && last && last.cost - cost >= REAL_CHANGE_MS ? `${seconds(cost)} ${short}. Last time it was ${seconds(last.cost).replace(' s', '')}.` : say);

/** What happened, and what to do about it. */
export interface Told { fact: string; line?: string }
export const inFull = ({ fact, line }: Told): string => (line ? `${fact} ${line}` : fact);
/** A takeaway as what happened and what to do about it. */
export function apart(text: string): Told {
  const [fact, line] = text.split(/(?<=\.) (?=[A-Z])/);
  return { fact, line };
}

/** `before` is which pair went in before this one: none after the cross. `plain`: what could be seen all that time. */
export const lookWords = (name: string, ms: number, before: number, plain: 'corner' | 'edge' | 'pieces' | null): Told => ({
  fact: `${name[0].toUpperCase()}${name.slice(1)} took ${seconds(ms)} to find.`,
  line: !before ? 'Find it while you finish the cross.'
    : plain ? `Its ${plain} never moved while pair ${before} went in.` : `Find it while pair ${before} goes in.`,
});

/** An OLL in two looks: the first, and the second. */
export const ollLookWords = (look: number, ms: number): Told => (look
  ? { fact: `The corners took ${seconds(ms)} to see.`, line: 'Watch them while you finish the edges.' }
  : { fact: `You looked at OLL for ${seconds(ms)}.`, line: 'Watch yellow as the last pair goes in.' });

/** For a last-layer case where the app showed the turns. One without a name is told by its shape. */
export function helpWords(id: CaseId): string {
  const { name, shape, step } = caseOf(id);
  const which = step === 'pll' ? `the ${name} perm` : name === id ? `the ${shape.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())} shape` : name;
  return `You needed help with ${which}. Practice it while it’s fresh.`;
}

export const typed = (turns: string) => turns.replaceAll("'", '′');

/** What a mistake was and what it cost. */
export function mistakeWords({ mistake: { during, alg, redone: { cross, pairs } }, done, start, end }: Pick<StepReview, 'done' | 'start' | 'end'> & { mistake: Mistake }): string {
  const isPair = during === 'pair' && !cross && pairs.length > 0;
  const name = alg ? trackName(alg.id) : during.toUpperCase();
  const what = isPair ? (pairs.length > 1 ? `${pairs.length} pairs came out.` : `The ${pairName(pairSlot(pairs[0]))} pair came out.`)
    : during === 'pair' ? 'The cross came apart.'
      : alg?.turned && alg.should ? `${typed(alg.should)} here, not ${typed(alg.turned)}.` : `${name[0].toUpperCase()}${name.slice(1)} went wrong.`;
  return `${what} ${done ? `It cost ${seconds(end - start)}.` : 'That ended the solve.'}`;
}
