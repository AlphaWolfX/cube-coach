import { pairName } from '../f2l';
import { type CaseId, caseOf, trackName } from '../lastlayer';
import { pairSlot } from './cases';
import type { Mistake } from './mistakes';
import type { StepReview } from './review';
import type { Takeaway, Words } from './takeaway';

/** The same sentence with other numbers and colours still sounds the same. */
const sound = (text: string) => text.replace(/\d+(\.\d+)?/g, '0').replace(/(red|green|orange|blue)-(red|green|orange|blue)/, '');

/** Less than this is no real change. Tenths of a second, as shown. */
const SAME = 3;

/** How this solve compares with the one before, when that was about the same thing. */
function change(what: string, cost: number, last: number): string {
  const tenths = Math.round(cost / 100) - Math.round(last / 100);
  if (Math.abs(tenths) < SAME) return `${what}, about the same as last time.`;
  return `${what}, ${(Math.abs(tenths) / 10).toFixed(1)} s ${tenths > 0 ? 'more' : 'less'} than last time.`;
}

/**
 * Picks the words. The first time that's the best way to say it. When the solves just before
 * were told the same (`last`, and so many `inARow`), it goes round the others, so that it never
 * sounds the same twice running if there's another way.
 */
export function findWords({ what, say: [best, ...others] }: Words, cost: number, last: Takeaway | null, inARow: number): string {
  if (!last) return best;
  const ways = [best, ...(what ? [change(what, cost, last.cost)] : []), ...others];
  const turn = inARow % ways.length;
  return [...ways.slice(turn), ...ways.slice(0, turn)].find((text) => sound(text) !== sound(last.text)) ?? best;
}

/** Seconds, cut like every time on screen, so that all of them say the same. */
export const seconds = (ms: number): string => `${(Math.floor(ms / 100) / 10).toFixed(1)} s`;

/** What happened, and what to do about it. */
export interface Told { fact: string; line: string }

/** `before` is which pair went in before this one: none after the cross. `plain`: what could be seen all that time. */
export const lookWords = (name: string, ms: number, before: number, plain: 'corner' | 'edge' | 'pieces' | null): Told => ({
  fact: `${name[0].toUpperCase()}${name.slice(1)} took ${seconds(ms)} to find.`,
  line: !before ? 'Find it while you finish the cross.'
    : plain ? `Its ${plain} never moved while pair ${before} went in.` : `Find it while pair ${before} goes in.`,
});

/** For a last-layer case where the app showed the turns. One without a name is told by its shape. */
export function helpWords(id: CaseId): string {
  const { name, shape, step } = caseOf(id);
  const which = step === 'pll' ? `the ${name} perm` : name === id ? `the ${shape.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())} shape` : name;
  return `You needed help with ${which}. Practice it while it’s fresh.`;
}

const typed = (turn: string) => turn.replace("'", '′');

/** What a mistake was and what it cost. */
export function mistakeWords({ mistake: { during, alg, redone: { cross, pairs } }, done, start, end }: Pick<StepReview, 'done' | 'start' | 'end'> & { mistake: Mistake }): string {
  const isPair = during === 'pair' && !cross && pairs.length > 0;
  const name = alg ? trackName(alg.id) : during.toUpperCase();
  const what = isPair ? (pairs.length > 1 ? `${pairs.length} pairs came out.` : `The ${pairName(pairSlot(pairs[0]))} pair came out.`)
    : during === 'pair' ? 'The cross came apart.'
      : alg?.turned && alg.should ? `${typed(alg.should)} here, not ${typed(alg.turned)}.` : `${name[0].toUpperCase()}${name.slice(1)} went wrong.`;
  return `${what} ${done ? `It cost ${seconds(end - start)}.` : 'That ended the solve.'}`;
}
