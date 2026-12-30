import { isClean } from './skill';
import { type Attempt, type Task, isLastLayer, kindOf } from './types';
import { LOOK_FIRST } from './weak';

/** Goes needed before a best means anything. */
const ENOUGH = 5;

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (n: number) => NUMBERS[n] ?? String(n);
/** Such as "Three more solves". */
export const count = (n: number, what: string): string => {
  const words = `${inWords(n)} ${what}${n === 1 ? '' : 's'}`;
  return words[0].toUpperCase() + words.slice(1);
};
const spent = ({ seeMs, turnMs }: Attempt) => (seeMs ?? Infinity) + turnMs;

export interface RemarkFacts {
  /** Doing the same turns again finishes it. */
  again: boolean;
  /** How to tell which way to hold it, from the coach. Empty if unknown. */
  angle: string;
}

/**
 * One sentence after a go at a last-layer case, or nothing, which is usual. The cross and pair coaches look back on a
 * go themselves. `earlier` is the same item's goes before it, oldest first.
 */
export function remark(go: Attempt, earlier: readonly Attempt[], { again, angle }: RemarkFacts): string {
  const { mistake, pause } = go;
  if (!isLastLayer(go.item)) return '';
  switch (mistake?.kind) {
    case 'twin': return again ? 'Other way round. Do the same again and it’s solved.' : 'Other way round.';
    case 'angle': return `Right one, wrong angle. ${angle}`.trim();
    case 'long': return 'Solved, but one algorithm does it all.';
  }
  if (go.mode === 'learn') return '';

  const before = earlier.filter(({ source, mode }) => source === 'drill' && mode !== 'learn');
  const sameSlip = before.slice(-2).some((old) => old.mistake?.kind === 'turn' && mistake?.kind === 'turn'
    && old.mistake.step === mistake.step && old.mistake.did === mistake.did);
  if (mistake?.due && sameSlip) return `It’s ${mistake.due} there, not ${mistake.did}.`;
  if (!isClean(go)) return '';

  const last = before.at(-1);
  if (pause && last?.pause?.step === pause.step) return `You stop before ${pause.before} each time.`;
  const clean = before.filter(isClean);
  if (clean.length >= ENOUGH && spent(go) < Math.min(...clean.map(spent))) return 'Your fastest yet.';
  return '';
}

/** Turns of the solver's own that worked twice lately and aren't on our list, so the app can offer to keep them. */
export function ownWay(goes: readonly Attempt[]): string | null {
  const own = goes.slice(-ENOUGH).flatMap((go) => go.own ?? []);
  return own.find((way, i) => own.indexOf(way) < i) ?? null;
}

/** What to do, the first time an exercise of this kind comes up. Empty after that, and for algorithms, which show themselves. */
export function howTo({ item, mode }: Task, attempts: readonly Attempt[]): string {
  const kind = kindOf(item);
  const isBlind = mode === 'blind';
  const isSame = (go: Attempt) => go.source === 'drill' && (kind === 'look' ? go.item === item : kindOf(go.item) === kind && (go.mode === 'blind') === isBlind);
  if (isLastLayer(item) || attempts.some(isSame)) return '';
  if (kind === 'cross') return isBlind ? 'Plan it all. The cube goes dark at your first turn.' : 'Plan every turn before the first one.';
  if (kind === 'f2l') return 'Bring the two together, then slide them in.';
  return item === LOOK_FIRST ? 'One turn on every beat, from the cross straight on to a pair.' : 'One turn on every beat. Look for the next pair meanwhile.';
}
