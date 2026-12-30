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
