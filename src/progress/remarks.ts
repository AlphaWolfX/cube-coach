import type { Averages } from './averages';
import { dayOf, startOf } from './days';
import { formatDifference, formatRough, formatSeconds, formatTime } from './format';
import { type Reviewed, STEP_NAMES, type StepName } from './steps';
import { type Change, type Changes, type StepChanges, stepChanges, timeChanges } from './trends';
import { beaten, level, levelSize, nextTarget, usualTime } from './usual';

/** One thing worth saying. `kind` is for how it looks: a best deserves more than a slow solve. */
export interface Remark { kind: 'best' | 'faster' | 'slower' | 'usual'; text: string }

/** Rounded down, so it's never longer than claimed. A longer unit is only used from two up, or it would jump back. */
function lengthOf(days: number): string {
  if (days < 14) return 'a week';
  if (days < 61) return `${Math.floor(days / 7)} weeks`;
  return days < 731 ? `${Math.floor(days / 30.44)} months` : `${Math.floor(days / 365.25)} years`;
}

/** The averages of 50 and 100 move a little with every solve. Smaller gains than this aren't news. */
const LONG_GAIN = 300;
/** After a break this long, a solve is only compared with what came after it. */
const BREAK_DAYS = 14;

/** The one thing to say about the latest solve. Null if there's nothing to say. */
export function afterSolve(averages: Averages): Remark | null {
  const { solves } = averages;
  const index = solves.length - 1;
  const time = averages.at(1);
  if (time === null || time === Infinity) return null;

  const day = dayOf(new Date(solves[index].at));
  const today = startOf(day).toISOString();
  for (const [size, from] of [[1, 20], [100, 200], [50, 100], [12, 24], [5, 10]] as const) {
    const bests = averages.bests(size);
    const [last, best] = bests.slice(-2);
    if (index + 1 < from || best?.index !== index) continue;
    // 50 and 100 count from the best before today, and only the first time today that they're clearly past it.
    const long = size >= 50;
    const old = long ? bests.findLast(({ at }) => at < today) : last;
    if (!old || (long && (old.value - best.value < LONG_GAIN || old.value - last.value >= LONG_GAIN))) continue;
    const by = formatTime(old.value - best.value);
    return { kind: 'best', text: size === 1 ? `Your fastest solve, by ${by}.` : `Your best average of ${size}, by ${by}.` };
  }

  // Only time with slower solves in it counts, so go back no further than a faster one or a break.
  let first = index;
  let since = 0;
  while (first > 0 && averages.at(1, first - 1)! > time) {
    const ago = day - dayOf(new Date(solves[first - 1].at));
    if (ago - since > BREAK_DAYS) break;
    first--;
    since = ago;
  }
  if (index - first >= 30 && since >= 7) return { kind: 'best', text: `Your fastest in ${lengthOf(since)}.` };

  const usual = usualTime(averages, index);
  if (!usual || usual.middle === Infinity) return null;
  if (time >= usual.low && time <= usual.high) return { kind: 'usual', text: 'About usual' };
  return { kind: time < usual.middle ? 'faster' : 'slower', text: `${formatDifference(time, usual.middle)} than usual` };
}

const NAMES: Record<StepName, string> = { cross: 'The cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
/** Smaller changes than these aren't worth a sentence, however certain. */
const [WORTH_SAYING, STEP_WORTH_SAYING] = [500, 300];

/** Five things are looked at, twice each, so each has to be more certain for the sentence to be right 19 times out of 20. */
function real(changes: Changes, period: keyof Changes, worth: number): Change | null {
  const { [period]: change, month } = changes;
  if (!change || Math.abs(change.by) <= Math.max(change.wideMargin, worth)) return null;
  // What changed since two months ago isn't the news if it has probably been going the other way since.
  return month && month.by * change.by < 0 && Math.abs(month.by) > month.margin / 2 ? null : change;
}

/** Named after the days it was really compared with. */
function agoText(days: number): string {
  if (days >= 25 && days <= 35) return 'a month ago';
  return days < 53 ? `${Math.round(days / 7)} weeks ago` : '2 months ago';
}

const kindOf = ({ by }: Change) => (by < 0 ? 'faster' : 'slower');
const sinceText = (change: Change) => `${formatRough(change.by, change.margin)} ${kindOf(change)} than ${agoText(change.ago)}`;

/** Where most of a step's change comes from, as far as that's certain too. */
function cause(changes: StepChanges, period: keyof Changes): string {
  const [total, thinking, turning, turns] = (['total', 'thinking', 'turning', 'turns'] as const).map((part) => changes[part][period]!);
  const most = (part: Change) => part.by / total.by >= 0.7 && Math.abs(part.by) > part.margin;
  const down = total.by < 0;
  if (most(thinking)) return `, mostly from ${down ? 'shorter' : 'longer'} pauses`;
  if (!most(turning)) return '';
  // Less time turning is fewer turns, faster ones, or some of both.
  const byTurns = (turn: number) => turn / turns.now / (turning.by / turning.now);
  const [one, other] = [byTurns(turns.by - turns.margin), byTurns(turns.by + turns.margin)];
  if (Math.min(one, other) > 0.5) return `, mostly from ${down ? 'fewer' : 'more'} turns`;
  if (Math.max(one, other) < 0.5) return `, mostly from turning ${down ? 'faster' : 'slower'}`;
  return `, mostly from ${down ? 'less' : 'more'} time turning`;
}

/**
 * What changed most since a month ago or, if that isn't certain, since two. Null unless
 * something really did. It never says that nothing changed: day-to-day differences are too
 * big to be sure of that.
 */
export function whatChanged(averages: Averages, reviewed: readonly Reviewed[], now: Date): Remark | null {
  const whole = timeChanges(averages.solves, now);
  const steps = stepChanges(reviewed, now);
  const periods = ['month', 'twoMonths'] as const;
  const overalls = periods.map((period) => real(whole, period, WORTH_SAYING));
  for (const [i, period] of periods.entries()) {
    const overall = overalls[i];
    let step: { name: StepName; change: Change } | null = null;
    for (const name of STEP_NAMES) {
      const change = real(steps[name].total, period, STEP_WORTH_SAYING);
      // A step that went the other way would hide what happened to the whole solve.
      if (!change || overalls.some((other) => other && other.by * change.by < 0)) continue;
      if (Math.abs(change.by) > Math.abs(step?.change.by ?? 0)) step = { name, change };
    }
    // If everything seems to have got a bit faster, one step's share isn't the news.
    if (step && Math.abs(step.change.by) >= Math.abs(whole[period]?.by ?? 0) / 2) {
      const { name, change } = step;
      return { kind: kindOf(change), text: `${NAMES[name]} is ${sinceText(change)}${cause(steps[name], period)}.` };
    }
    if (overall) {
      const text = sinceText(overall);
      return { kind: kindOf(overall), text: `${text[0].toUpperCase()}${text.slice(1)}.` };
    }
  }
  return null;
}

/** How often the latest solves were already under a goal: the next round one if left out. Null if none was. */
export function towardsTarget(averages: Averages, target: number | null = nextTarget(level(averages) ?? 0)): { target: number; text: string } | null {
  const size = levelSize(averages);
  if (!size || size < 12 || target === null) return null;
  const count = beaten(averages, target, size);
  return count ? { target, text: `${count} of your last ${size} ${count === 1 ? 'was' : 'were'} under ${formatSeconds(target)}.` } : null;
}
