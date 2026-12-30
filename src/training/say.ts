import { turnsNeeded, wasPlanned } from './blind';
import { wasTooFast } from './lookahead';
import { isClean } from './skill';
import { type Attempt, isLastLayer } from './types';

/** Looking this many times longer than turning is where the time is. */
const LOOKING = 2;
const LOOKING_MS = 1_500;
/** Goes needed before a best means anything. */
const ENOUGH = 5;

const NUMBERS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (n: number) => NUMBERS[n] ?? String(n);
/** Such as "Three more solves". */
export const count = (n: number, what: string): string => {
  const words = `${inWords(n)} ${what}${n === 1 ? '' : 's'}`;
  return words[0].toUpperCase() + words.slice(1);
};
const tenths = (ms: number) => (ms / 1000).toFixed(1);
const spent = ({ seeMs, turnMs }: Attempt) => (seeMs ?? Infinity) + turnMs;

export interface RemarkFacts {
  /** Doing the same turns again finishes it. */
  again: boolean;
  /** How to tell which way to hold it, from the coach. Empty if unknown. */
  angle: string;
}

/** One sentence after a go, or nothing, which is usual. `earlier` is the same item's goes before it, oldest first. */
export function remark(go: Attempt, earlier: readonly Attempt[], { again, angle }: RemarkFacts): string {
  const { mistake, pause } = go;
  if (go.mode === 'blind') return blindRemark(go);
  switch (mistake?.kind) {
    case 'twin': return again ? 'Other way round. Do the same again and it’s solved.' : 'Other way round.';
    case 'angle': return angle ? `Right one, wrong angle: ${angle}.` : 'Right one, wrong angle.';
    case 'long': return isLastLayer(go.item) ? 'Solved, but one algorithm does it all.' : `${count(mistake.turns!, 'turn')} would do it.`;
  }
  if (go.mode === 'learn') return '';

  const before = earlier.filter(({ source, mode }) => source === 'drill' && mode !== 'learn');
  // Once is enough while it keeps slowing down.
  if (go.bpm) return wasTooFast(go) && !(before.length && wasTooFast(before.at(-1)!)) ? 'Slower now, so you never have to stop.' : '';
  const sameSlip = before.slice(-2).some((old) => old.mistake?.kind === 'turn' && mistake?.kind === 'turn'
    && old.mistake.step === mistake.step && old.mistake.did === mistake.did);
  if (mistake?.due && sameSlip) return `It’s ${mistake.due} there, not ${mistake.did}.`;
  if (!isClean(go) || !isLastLayer(go.item)) return '';

  const last = before.at(-1);
  if (pause && last?.pause?.step === pause.step) return `You stop before ${pause.before} each time.`;
  if (isLooking(go) && !(last && isLooking(last))) return `${tenths(go.seeMs!)} to see it, ${tenths(go.turnMs)} to turn it.`;
  const clean = before.filter(isClean);
  if (clean.length >= ENOUGH && spent(go) < Math.min(...clean.map(spent))) return `Your fastest yet: ${tenths(spent(go))}.`;
  return '';
}

const isLooking = ({ seeMs, turnMs }: Attempt) => seeMs !== null && seeMs > LOOKING_MS && seeMs > LOOKING * turnMs;

function blindRemark(go: Attempt): string {
  if (!go.ok) return 'Same one again, with the cube showing.';
  if (wasPlanned(go)) return '';
  return go.planned ? `You stopped after ${inWords(go.planned)} of ${inWords(go.turns)}.` : `${count(turnsNeeded(go.item), 'turn')} would do it.`;
}

/** Turns of the solver's own that worked twice lately and aren't on our list, so the app can offer to keep them. */
export function ownWay(goes: readonly Attempt[]): string | null {
  const own = goes.slice(-ENOUGH).flatMap((go) => go.own ?? []);
  return own.find((way, i) => own.indexOf(way) < i) ?? null;
}
