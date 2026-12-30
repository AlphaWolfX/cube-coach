import { OPPOSITE, SOLVING_HOLD, algTurns } from '../cube/hold';
import type { Turn } from '../cube/state';
import { type Written, readChunks } from './algs';
import type { Case } from './cases';
import { type Ease, easeOf, easiestWay } from './ease';
import { matchAlg } from './recognise';

/** What turns are called, whichever side they were done from: the listed algorithm they are, or else as they're best held. */
export const nameWay = (turns: readonly Turn[]): string => matchAlg(turns)?.alg.text ?? easiestWay(turns).text;

const names = new Map<string, string>();
/** The same for an algorithm as someone wrote it. */
export function nameOfWay(text: string): string {
  let name = names.get(text);
  if (!name) names.set(text, name = nameWay(algTurns(text, SOLVING_HOLD)));
  return name;
}

export interface Suggestion {
  /** A listed algorithm. */
  alg: string;
  /** In a few words, without a full stop: "5 turns shorter, no regrips". */
  why: string;
}

/** Learning another one costs weeks, so it has to be worth this much of the turning, and this many easy turns. */
const WORTH = 0.15;
const WORTH_TURNS = 1.5;
/** The one we teach first is that for a reason, so another one has to be this much easier to be suggested before it. */
const FIRST = 0.95;
const FEWER = 2;
const MOSTLY = 0.75;
const LESS = 0.7;
const REASONS = 2;
const SECOND = 1_000;

const rate = (alg: Written): { alg: Written; ease: Ease } => ({ alg, ease: easeOf(alg) });

function reasons(theirs: Ease, ours: Ease, savesMs: number): string {
  const fewer = theirs.moves - ours.moves;
  const seconds = Math.round(savesMs / SECOND);
  const found = [
    fewer >= FEWER && `${fewer} turns shorter`,
    theirs.regrips > ours.regrips && !ours.regrips && 'no regrips',
    theirs.rotations > ours.rotations && !ours.rotations && 'without turning the cube',
    theirs.back > 0 && !ours.back && 'nothing at the back',
    theirs.handy < LESS && ours.handy >= MOSTLY && 'mostly R and U',
    savesMs >= SECOND && `about ${seconds} ${seconds === 1 ? 'second' : 'seconds'} faster`,
    'easier on the hands',
  ].filter((reason) => reason !== false).slice(0, REASONS);
  // The last one is only for when there's no better reason.
  const why = (found.length > 1 ? found.filter((reason) => reason !== 'easier on the hands') : found).join(', ');
  return why[0].toUpperCase() + why.slice(1);
}

/**
 * A listed algorithm that's clearly better than the one they use for a case, or null. `turningMs` is how long theirs
 * usually takes them: the same hands do the other one at the same pace. Nobody who does the one we teach first is
 * told to change.
 */
export function suggestion(it: Case, theirs: string, turningMs = 0): Suggestion | null {
  const [first] = it.algs;
  if (theirs === first.text) return null;
  const used = easeOf(readChunks(theirs));
  const [best] = it.algs.filter(({ sameTurns, text }) => !sameTurns && text !== theirs).map(rate)
    .toSorted((a, b) => a.ease.effort * (a.alg === first ? FIRST : 1) - b.ease.effort * (b.alg === first ? FIRST : 1));
  if (!best) return null;
  const saves = used.effort - best.ease.effort;
  if (saves < WORTH_TURNS || saves < WORTH * used.effort) return null;
  return { alg: best.alg.text, why: reasons(used, best.ease, (turningMs * saves) / used.effort) };
}

const SLICE = /[MES]/;
/** They turn two opposite sides, such as `F B'`, where the algorithm we teach first turns the middle layer: that's what to learn, whatever else is easier. */
export function lacksMiddle({ algs: [first] }: Case, theirs: string): boolean {
  if (!SLICE.test(first.text) || SLICE.test(theirs)) return false;
  const turns = algTurns(theirs, SOLVING_HOLD);
  return turns.some(({ face }, i) => turns[i + 1]?.face === OPPOSITE[face]);
}

/** "13 turns", and what makes it hard or easy, for choosing between a few. */
export function describe(alg: Pick<Written, 'chunks' | 'moves'>): string {
  const { moves, regrips, rotations, back, handy } = easeOf(alg);
  const more = rotations ? 'the cube turns' : back ? 'turns at the back' : regrips ? 'a regrip' : handy === 1 ? 'only R and U' : handy >= MOSTLY ? 'mostly R and U' : '';
  return `${moves} turns${more && `, ${more}`}`;
}
