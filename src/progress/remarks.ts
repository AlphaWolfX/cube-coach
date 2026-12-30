import type { Averages } from './averages';
import { dayOf, startOf } from './days';
import { formatDifference, formatRough, formatSeconds, formatTime } from './format';
import { type Reviewed, STEP_NAMES, type StepName } from './steps';
import { type Change, type StepChange, stepChanges, timeChange } from './trends';
import { beaten, level, nextTarget, usualTime } from './usual';

/** One thing worth saying. `kind` is for how it looks: a best deserves more than a slow solve. */
export interface Remark { kind: 'best' | 'faster' | 'slower' | 'usual'; text: string }

const plural = (count: number, one: string) => (count === 1 ? `a ${one}` : `${count} ${one}s`);

function lengthOf(days: number): string {
  if (days < 60) return plural(Math.floor(days / 7), 'week');
  return days < 730 ? plural(Math.floor(days / 30.44), 'month') : plural(Math.floor(days / 365.25), 'year');
}

/** The one thing to say about the latest solve. Null if there's nothing to say. */
export function afterSolve(averages: Averages): Remark | null {
  const { solves } = averages;
  const index = solves.length - 1;
  const time = averages.at(1);
  if (time === null || time === Infinity) return null;

  // 50 and 100 only count against this morning's best, or a good day would say so on every solve.
  const today = startOf(dayOf(new Date(solves[index].at))).toISOString();
  for (const [size, from] of [[1, 20], [100, 200], [50, 100], [12, 24], [5, 10]] as const) {
    const [old, best] = averages.bests(size).slice(-2);
    if (index + 1 < from || best?.index !== index || (size >= 50 && old.at >= today)) continue;
    const by = formatTime(old.value - best.value);
    return { kind: 'best', text: size === 1 ? `Your fastest solve, by ${by}.` : `Your best average of ${size}, by ${by}.` };
  }

  const days = dayOf(new Date(solves[index].at));
  let faster = index - 1;
  while (faster >= 0 && averages.at(1, faster)! > time) faster--;
  const since = faster < 0 ? 0 : days - dayOf(new Date(solves[faster].at));
  if (index - faster > 30 && since >= 7) return { kind: 'best', text: `Your fastest in ${lengthOf(since)}.` };

  const usual = usualTime(averages, index);
  if (!usual || usual.middle === Infinity) return null;
  if (time >= usual.low && time <= usual.high) return { kind: 'usual', text: 'About usual' };
  return { kind: time < usual.middle ? 'faster' : 'slower', text: `${formatDifference(time, usual.middle)} than usual` };
}

const NAMES: Record<StepName, string> = { cross: 'The cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
/** Smaller changes than these aren't worth a sentence, however certain. Milliseconds a month. */
const [WORTH_SAYING, STEP_WORTH_SAYING] = [500, 300];
/** Five things are looked at, so each has to be more certain for the sentence to be right 19 times out of 20. */
const real = (change: Change | null, worth: number): Change | null =>
  (change && Math.abs(change.perMonth) > Math.max(change.wideMargin, worth) ? change : null);

/** The change since a month ago, or over as many whole weeks as there are. */
function sinceText({ perMonth, margin, span }: Change): string {
  const days = span < 28 ? span - (span % 7) : 30;
  const change = formatRough((perMonth * days) / 30, (margin * days) / 30);
  return `${change} ${perMonth < 0 ? 'faster' : 'slower'} than ${days < 30 ? lengthOf(days) : 'a month'} ago`;
}

/** Where most of a step's change comes from, as far as that's certain too. */
function cause({ total, thinking, turning, turns }: StepChange): string {
  const most = (part: Change | null) => total && part && part.perMonth / total.perMonth >= 0.7 && Math.abs(part.perMonth) > part.margin;
  const down = total!.perMonth < 0;
  if (most(thinking)) return `, mostly from ${down ? 'shorter' : 'longer'} pauses`;
  if (!most(turning)) return '';
  // Less time turning is fewer turns, faster ones, or some of both.
  const byTurns = (turn: number) => turn / turns!.average / (turning!.perMonth / turning!.average);
  const [one, other] = [byTurns(turns!.perMonth - turns!.margin), byTurns(turns!.perMonth + turns!.margin)];
  if (Math.min(one, other) > 0.5) return `, mostly from ${down ? 'fewer' : 'more'} turns`;
  if (Math.max(one, other) < 0.5) return `, mostly from turning ${down ? 'faster' : 'slower'}`;
  return `, mostly from ${down ? 'less' : 'more'} time turning`;
}

const kindOf = ({ perMonth }: Change) => (perMonth < 0 ? 'faster' : 'slower');

/**
 * What changed most in the last month or so. Null unless something really did, or it's
 * certain that nothing did.
 */
export function whatChanged(averages: Averages, reviewed: readonly Reviewed[], now: Date): Remark | null {
  const whole = timeChange(averages.solves, now);
  const overall = real(whole, WORTH_SAYING);
  const steps = stepChanges(reviewed, now);
  let step: { name: StepName; change: Change } | null = null;
  for (const name of STEP_NAMES) {
    const change = real(steps[name].total, STEP_WORTH_SAYING);
    if (change && Math.abs(change.perMonth) > Math.abs(step?.change.perMonth ?? 0)) step = { name, change };
  }
  // If everything got a bit faster, one step's share isn't the news.
  if (step && Math.abs(step.change.perMonth) >= Math.abs(overall?.perMonth ?? 0) / 2) {
    const { name, change } = step;
    return { kind: kindOf(change), text: `${NAMES[name]} is ${sinceText(change)}${cause(steps[name])}.` };
  }
  if (overall) {
    const text = sinceText(overall);
    return { kind: kindOf(overall), text: `${text[0].toUpperCase()}${text.slice(1)}.` };
  }
  const current = level(averages);
  if (current === null || !whole || Math.abs(whole.perMonth) + whole.margin > 1_000) return null;
  return { kind: 'usual', text: `Steady at about ${formatSeconds(current)}.` };
}

/** How close the next goal is. Null if no recent solve got there yet. */
export function towardsTarget(averages: Averages): { target: number; text: string } | null {
  const target = nextTarget(level(averages) ?? 0);
  if (target === null || averages.solves.length < 12) return null;
  const { count, of } = beaten(averages, target);
  return count ? { target, text: `${count} of your last ${of} ${count === 1 ? 'was' : 'were'} under ${formatSeconds(target)}.` } : null;
}
