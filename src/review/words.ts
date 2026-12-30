import { trackName } from '../lastlayer';
import { pairName } from './facts';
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

const written = (turn: string) => turn.replace("'", '′');
const listed = (things: readonly string[]) => [things.slice(0, -1).join(', '), ...things.slice(-1)].filter(Boolean).join(' and ');

function happened({ during, alg, redone: { cross, pairs } }: Mistake, aloud: boolean): string {
  if (during === 'pair') return cross || !pairs.length ? 'The cross came apart.' : pairs.length > 1 ? `${pairs.length} pairs came out.` : `T${pairName(pairs[0]).slice(1)} came out.`;
  const name = alg ? trackName(alg.id) : during.toUpperCase();
  if (alg?.turned && alg.should && !aloud) return `You turned ${written(alg.turned)}, not ${written(alg.should)}, in ${name}.`;
  return `${name[0].toUpperCase()}${name.slice(1)} went wrong.`;
}

/** What a mistake was and what it cost. Its time is cut like every time on screen, so that both say the same. Turns aren't read out. */
export function mistakeWords({ mistake, done, start, end }: Pick<StepReview, 'done' | 'start' | 'end'> & { mistake: Mistake }, aloud = false): string {
  const what = happened(mistake, aloud);
  if (!done) return `${what} That ended the solve.`;
  const { cross, pairs, oll } = mistake.redone;
  const cost = `cost ${(Math.floor((end - start) / 100) / 10).toFixed(1)} s.`;
  if (mistake.during === 'pair' && !(cross && pairs.length)) return `${what} Redoing ${pairs.length > 1 ? 'them' : 'it'} ${cost}`;
  const again = [cross && 'the cross', pairs.length && (pairs.length > 1 ? `${pairs.length} pairs` : 'a pair'), oll && 'OLL'].filter((one) => one) as string[];
  return `${what} ${again.length ? `Redoing ${listed(again)}` : 'It'} ${cost}`;
}
