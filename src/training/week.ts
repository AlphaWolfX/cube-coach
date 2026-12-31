import { dayOf } from './days';
import type { Focus } from './focus';
import { SEEING, type StepSpot, counted, spotTarget, spotTimes, stepParts, weakSpots } from './targets';
import { type ItemId, type SolveReport, kindOf } from './types';

/** A whole number for each local week, Monday to Sunday, one higher every week. A week begins when its Monday does: see `dayOf`. */
export const weekOf = (at: string | number | Date): number => Math.floor((dayOf(at) + 3) / 7);

/** What a week is about: a part of the solve, or one case of it that keeps going wrong. Kept as a note, so it's the same all week. */
export interface WeekChoice { week: number; spot: StepSpot; item?: ItemId }

export interface WeekFocus extends WeekChoice {
  /** How far it's over what the target allows, in milliseconds, as recent solves show it. For a case: what it costs in an average solve. */
  overMs: number;
  /** The half of it that the time is lost in, where it's clearly one of them. */
  part?: 'looking' | 'turning';
  /** For a case: how often it went wrong lately. */
  wrong?: { value: number; of: number };
  /** What it usually takes in this week's solves and in last week's. For a case: the part of its goes that went wrong. Null with too few to say. */
  thisWeek: number | null;
  lastWeek: number | null;
  /** For a case: how often it came up in this week's solves, and went wrong. */
  met?: { wrong: number; of: number };
  /** Recent solves are within the target, or the case goes right again. It's still the week's focus. */
  isMet: boolean;
}

/** Fewer solves than this in a week say nothing about it. */
const WEEK_ENOUGH = 3;
/** And a case that came up less often than this. */
const CASE_ENOUGH = 2;
/** One half of a step is the reason if it's this much of what the step is over. */
const MOSTLY = 2 / 3;
/** A case is the thing to work on if it's this much of what its step loses. */
const MOST_OF_STEP = 1 / 2;

const worstWrong = (cases: readonly Focus[]): Focus | undefined =>
  cases.filter(({ trouble, costMs }) => trouble === 'wrong' && costMs > 0).toSorted((a, b) => b.costMs - a.costMs)[0];

/**
 * The one thing this week is about: what's furthest over the target in recent solves. `kept` is what was chosen before, and
 * as long as that's for this week nothing else is chosen. `cases`: the last-layer cases that cost time, from `focusOn`.
 * Null with too few solves, or with nothing over the target.
 */
export function chooseWeek(reports: readonly SolveReport[], goalMs: number, now: string | number | Date, kept: WeekChoice | null, cases: readonly Focus[] = []): WeekChoice | null {
  const week = weekOf(now);
  if (kept?.week === week) return kept;
  const [worst] = weakSpots(reports, goalMs).filter(({ over }) => over > 0);
  // Without enough solves to know where the time goes, a few wrong goes say nothing either.
  const wrong = counted(reports).solves.length ? worstWrong(cases) : undefined;
  if (wrong) {
    const spot = kindOf(wrong.item) as 'oll' | 'pll';
    const isMost = !worst || wrong.costMs >= worst.over || (worst.spot === spot && wrong.costMs >= MOST_OF_STEP * worst.over);
    if (isMost) return { week, spot, item: wrong.item };
  }
  return worst ? { week, spot: worst.spot } : null;
}

/** The numbers that go with a week's focus, as they are now. */
export function weekFocus(choice: WeekChoice, reports: readonly SolveReport[], goalMs: number, cases: readonly Focus[] = []): WeekFocus {
  const { week, spot, item } = choice;
  const of = (which: number) => reports.filter(({ at }) => weekOf(at) === which);
  const inWeek = (measure: (solves: readonly SolveReport[]) => number) => {
    const [now, before] = [of(week), of(week - 1)].map((solves) => (solves.length >= WEEK_ENOUGH ? measure(solves) : null));
    return { thisWeek: now, lastWeek: before };
  };
  if (item) {
    const now = cases.find((one) => one.item === item && one.trouble === 'wrong');
    const goes = (which: number) => of(which).flatMap(({ steps }) => steps.flatMap((step) => step.cases ?? [])).filter((one) => one.item === item && !one.helped);
    const [met, before] = [goes(week), goes(week - 1)].map((some) => ({ wrong: some.filter(({ ok }) => !ok).length, of: some.length }));
    const share = (some: typeof met) => (some.of >= CASE_ENOUGH ? some.wrong / some.of : null);
    return { ...choice, overMs: now?.costMs ?? 0, ...(now?.figure && { wrong: now.figure }), thisWeek: share(met), lastWeek: share(before), met, isMet: !now };
  }
  const recent = counted(reports);
  const target = spotTarget(spot, goalMs);
  const over = recent.solves.length ? spotTimes(recent)[spot] - target : 0;
  const whole = { ...choice, overMs: over, ...inWeek((solves) => spotTimes({ solves })[spot]), isMet: over <= 0 };
  // Looking for the pairs and turning them are two spots already.
  if (spot === 'finding' || spot === 'pairs') return { ...whole, part: spot === 'finding' ? 'looking' : 'turning' };
  if (spot === 'cross' || !recent.solves.length) return whole;
  const parts = stepParts(recent, spot);
  const overs = { looking: parts.looking - SEEING * target, turning: parts.turning - (1 - SEEING) * target };
  const part = overs.looking > overs.turning ? 'looking' : 'turning';
  if (over <= 0 || overs[part] < MOSTLY * over) return whole;
  return { ...whole, part, overMs: overs[part], ...inWeek((solves) => stepParts({ solves }, spot)[part]) };
}

const NAMES: Record<StepSpot, string> = { cross: 'Cross', finding: 'Pairs', pairs: 'Pairs', oll: 'OLL', pll: 'PLL' };
/** Under this, better or worse is chance. */
const SAME_MS = 100;

/** Whole seconds from ten on, tenths below. */
export const secs = (ms: number): string => (ms >= 9_950 ? String(Math.round(ms / 1_000)) : (ms / 1_000).toFixed(1).replace(/\.0$/, ''));

/**
 * A week's focus in words: one line that names it with the number that matters, and how this week compares with the last.
 * `better` says which way that went, for an arrow. `caseName`: what a case is called, such as "T perm".
 */
export function weekWords(focus: WeekFocus, goalMs: number, caseName = ''): WeekWords {
  const words = wordsOf(focus, goalMs, caseName);
  const { spot, item, part, overMs, wrong, isMet } = focus;
  return {
    ...words,
    name: item ? caseName || NAMES[spot] : IN_A_ROW[spot] ?? `${NAMES[spot]}${part ? `, ${part}` : ''}`,
    figure: item ? (isMet || !wrong ? 'right again' : `wrong ${wrong.value} of ${wrong.of}`) : isMet ? 'on pace' : `${secs(overMs)} s over`,
  };
}

/** `line` says all of it, for reading aloud. In a row it's `name` on the left and `figure`, the number that matters, on the right. */
export interface WeekWords { line: string; name: string; figure: string; change: string; better: boolean | null }
/** After "This week:". The pairs are two things to work on, and each has its own name. */
const IN_A_ROW: Partial<Record<StepSpot, string>> = { cross: 'the cross', finding: 'finding pairs', pairs: 'turning pairs' };

function wordsOf(focus: WeekFocus, goalMs: number, caseName: string): Pick<WeekWords, 'line' | 'change' | 'better'> {
  const { spot, item, part, overMs, wrong, thisWeek, lastWeek, isMet } = focus;
  const pace = `your ${secs(goalMs)} s pace`;
  const name = item ? caseName || NAMES[spot] : NAMES[spot];
  const line = item
    ? isMet || !wrong ? `${name}: going right again` : `${name}: wrong ${wrong.value} of ${wrong.of} times`
    : isMet ? `${name}: ${part ? `${part} ` : ''}within ${pace}` : `${name}: ${secs(overMs)} s ${part ? `of ${part} ` : ''}over ${pace}`;
  if (item) {
    const { met } = focus;
    if (!met?.of) return { line, change: '', better: null };
    const better = thisWeek === null || lastWeek === null || thisWeek === lastWeek ? null : thisWeek < lastWeek;
    return { line, change: `Right ${met.of - met.wrong} of ${met.of} times this week`, better };
  }
  if (thisWeek === null || lastWeek === null) return { line, change: '', better: null };
  const gained = lastWeek - thisWeek;
  if (Math.abs(gained) < SAME_MS) return { line, change: 'Same as last week', better: null };
  return { line, change: `${secs(Math.abs(gained))} s ${gained > 0 ? 'faster' : 'slower'} than last week`, better: gained > 0 };
}
