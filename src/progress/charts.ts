import type { Averages } from './averages';
import { type Dated, dayOf, hasDate, startOf } from './days';
import { formatDate, formatSeconds } from './format';
import { type Reviewed, type StepName, timeOf } from './steps';
import { quantile } from './usual';

/** Drawing more than this many points shows nothing extra on a phone. */
const PLACES = 200;
/** With fewer solves than this, a smooth line would mostly show luck. */
const LEAST_FOR_LINE = 100;
/** How many solves the band goes by at each place, at least. */
const BAND_SOLVES = 100;

export interface Tick { at: number; label: string }
export interface Point { x: number; y: number }
/** `outside` marks one beyond the scale, to be drawn at its edge. */
export interface SolvePoint extends Point { id: string; outside: boolean }

export interface Scale { from: number; to: number; ticks: Tick[] }

/** x is the number of the solve, so that breaks leave no holes. y is milliseconds. */
export interface TimeChart {
  x: Scale;
  y: Scale;
  /** Every solve up to 200; beyond that, the middle one of each group. */
  points: SolvePoint[];
  /** Where 8 in 10 solves around each place fall, cut off at the top of the scale. Empty if every solve is shown. */
  band: { x: number; low: number; high: number }[];
  /**
   * Runs smoothly through the solves. It goes by at least 150, also ones before `last`, and
   * by a quarter of those shown: a chart of fewer solves follows them more closely. Empty
   * under 100 solves.
   */
  line: Point[];
  /** Every best single within the chart, never left out. */
  bests: SolvePoint[];
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1_800, 3_600].map((seconds) => seconds * 1_000);

/** A scale of three to five round times that covers a range. */
export function timeScale(low: number, high: number): Scale {
  const step = STEPS.find((size) => Math.ceil(high / size) - Math.floor(low / size) <= 4) ?? (high - low) / 3;
  const from = Math.floor(low / step) * step;
  const to = Math.max(Math.ceil(high / step) * step, from + 2 * step);
  const ticks: Tick[] = [];
  for (let at = from; at <= to; at += step) ticks.push({ at, label: formatSeconds(at) });
  return { from, to, ticks };
}

/**
 * Marks where days, months or years begin among solves, leaving out marks that would touch.
 * Among months, the first of a new year is marked with the year. Solves without a date get no mark.
 */
function dateScale(solves: readonly (Dated & { x: number })[], locale?: string): Scale {
  const [from, to] = [solves[0].x, solves[solves.length - 1].x];
  const dated = solves.filter(hasDate);
  if (!dated.length) return { from, to, ticks: [] };
  const days = dayOf(new Date(dated[dated.length - 1].at)) - dayOf(new Date(dated[0].at));
  const by = days <= 60 ? 'day' : days <= 550 ? 'month' : 'year';

  const starts: { x: number; date: Date }[] = [];
  for (let i = dated.length - 1; i >= 0; i--) {
    const date = new Date(dated[i].at);
    const start = new Date(date.getFullYear(), by === 'year' ? 0 : date.getMonth(), by === 'day' ? date.getDate() : 1).toISOString();
    // Skip to the first solve of this day, month or year.
    let low = 0;
    while (low < i) {
      const middle = (low + i) >> 1;
      if (dated[middle].at < start) low = middle + 1;
      else i = middle;
    }
    starts.push({ x: dated[i].x, date });
  }

  const isNewYear = ({ date }: { date: Date }, i: number) =>
    by === 'month' && i + 1 < starts.length && starts[i + 1].date.getFullYear() !== date.getFullYear();
  const labels: Record<typeof by, Intl.DateTimeFormatOptions> =
    { day: { day: 'numeric', month: 'short' }, month: { month: 'short' }, year: { year: 'numeric' } };
  const marks = starts.map((one, i) => {
    const newYear = isNewYear(one, i);
    return { at: one.x, newYear, label: formatDate(one.date, labels[newYear ? 'year' : by], locale) };
  });
  // “12 Dec” takes more room than “Dec”.
  const room = (to - from) / (by === 'day' ? 4 : 8);
  const ticks: Tick[] = [];
  // Years go first: without them, the same month could appear twice.
  for (const { at, label } of [...marks.filter(({ newYear }) => newYear), ...marks.filter(({ newYear }) => !newYear)]) {
    if (ticks.every((other) => Math.abs(other.at - at) >= room)) ticks.push({ at, label });
  }
  return { from, to, ticks: ticks.sort((a, b) => a.at - b.at) };
}

/**
 * A smooth line through noisy values, from place `from` on: at each place, a straight line
 * fitted to the values nearest to it. At the ends such lines swing with every lucky solve,
 * so a slope only counts as far as it's certain: without one, that's a plain average.
 */
export function smooth(points: readonly Point[], from = 0): Point[] {
  const shown = points.length - from;
  const width = Math.min(points.length, Math.max(150, Math.round(shown / 4)));
  const count = Math.min(PLACES, shown);
  let first = 0;
  return Array.from({ length: count }, (_, i) => {
    const { x } = points[from + Math.round((i * (shown - 1)) / Math.max(1, count - 1))];
    while (first + width < points.length && points[first + width].x - x < x - points[first].x) first++;
    const reach = Math.max(x - points[first].x, points[first + width - 1].x - x) + 1;
    let [weights, sumX, sumY, sumXX, sumXY, sumYY] = [0, 0, 0, 0, 0, 0];
    for (let j = first; j < first + width; j++) {
      const dx = points[j].x - x;
      const { y } = points[j];
      const near = Math.abs(dx / reach);
      const rest = 1 - near * near * near;
      const weight = rest * rest * rest;
      weights += weight;
      sumX += weight * dx;
      sumY += weight * y;
      sumXX += weight * dx * dx;
      sumXY += weight * dx * y;
      sumYY += weight * y * y;
    }
    const [middleX, middleY] = [sumX / weights, sumY / weights];
    const slope = (sumXY - sumX * middleY) / (sumXX - sumX * middleX);
    // What the slope explains, against what chance would: twice its standard error, squared.
    const explained = slope * (sumXY - sumX * middleY);
    const chance = 4 * Math.max(0, sumYY - sumY * middleY - explained) / weights;
    return { x, y: explained > chance ? middleY - middleX * slope * (1 - chance / explained) : middleY };
  });
}

export interface TimeChartOptions {
  /** Only this many of the latest solves. */
  last?: number;
  /** A time that has to be on the scale. */
  goal?: number;
  locale?: string;
}

/** Among the first few solves, being the fastest so far is nothing. */
const LEAST_BEFORE_BEST = 5;

/** A solve's place on a chart: its number, and its time or that of one step. */
interface Placed extends Dated, Point {}

/** Everything but the bests. The line goes by all of `counted`, the rest by those from `from` on. */
function chartOf(counted: readonly Placed[], from: number, x: Scale, goal: number): Omit<TimeChart, 'bests'> {
  // Solves before the first one shown count for the line too, so that it starts in the right place.
  const line = counted.length < LEAST_FOR_LINE ? [] : smooth(counted, from);
  const solves = counted.slice(from);
  const sorted = Float64Array.from(solves, ({ y }) => y).sort();
  // The slowest few may fall outside, or one long break in a solve would flatten everything else.
  const y = timeScale(Math.min(sorted[0], goal), Math.max(quantile(sorted, 0.975), ...line.map((point) => point.y)));

  const points: SolvePoint[] = [];
  const band: TimeChart['band'] = [];
  const groups = Math.min(PLACES, solves.length);
  let upper = 0;
  for (let g = 0; g < groups; g++) {
    const [first, end] = [Math.floor((g * solves.length) / groups), Math.floor(((g + 1) * solves.length) / groups)];
    const group = solves.slice(first, end);
    const middle = (group[0].x + group[group.length - 1].x) / 2;
    group.sort((a, b) => a.y - b.y);
    // An even group has two middle solves: take the faster and the slower one in turn.
    points.push(pointOf(group[(group.length - 1 + (group.length % 2 ? 0 : upper++ % 2)) >> 1], y));
    if (solves.length <= PLACES) continue;
    const around = Math.max(BAND_SOLVES, group.length);
    const start = Math.min(solves.length - around, Math.max(0, Math.round((first + end - around) / 2)));
    const times = solves.slice(start, start + around).map((one) => one.y).sort((a, b) => a - b);
    band.push({ x: middle, low: Math.min(y.to, quantile(times, 0.1)), high: Math.min(y.to, quantile(times, 0.9)) });
  }
  return { x, y, points, band, line };
}

const pointOf = ({ x, y, id }: Omit<Placed, 'at'>, scale: Scale): SolvePoint => ({ x, y, id, outside: y > scale.to });

/** Solve times over time. Null if there's nothing but DNFs. */
export function timeChart(averages: Averages, { last = Infinity, goal = Infinity, locale }: TimeChartOptions = {}): TimeChart | null {
  const { solves } = averages;
  const start = Math.max(0, solves.length - last);
  const all = solves.map(({ id, at }, i): Placed => ({ id, at, x: i + 1, y: averages.at(1, i)! }));
  const counted = all.filter(({ y }) => y < Infinity);
  const from = counted.findIndex(({ x }) => x > start);
  if (from < 0) return null;
  const chart = chartOf(counted, from, dateScale(all.slice(start), locale), goal);
  const bests = averages.bests(1).filter(({ index }) => index >= Math.max(start, LEAST_BEFORE_BEST)).map(({ index, value, id }) => pointOf({ x: index + 1, y: value, id }, chart.y));
  return { ...chart, bests };
}

/** Any more would be too thin to touch. */
const COLUMNS = 16;

/** A few solves in a row: what one step took on average. x is from the first to just after the last, by the number of the solve. */
export interface StepColumn { from: number; to: number; thinking: number; turning: number }
export interface StepChart {
  x: Scale;
  /** From zero. */
  y: Scale;
  columns: StepColumn[];
}

/** One step over time, in at most 16 columns of equally many solves. Skipped ones are left out. Null if there are no others. */
export function stepChart(reviewed: readonly Reviewed[], name: StepName, { last = Infinity, goal = 0, locale }: TimeChartOptions = {}): StepChart | null {
  const start = Math.max(0, reviewed.length - last);
  const solves = reviewed.slice(start);
  const count = Math.min(COLUMNS, solves.length);
  const columns = Array.from({ length: count }, (_, c) => [c, c + 1].map((edge) => Math.floor((edge * solves.length) / count))).flatMap(([from, to]) => {
    const done = solves.slice(from, to).map(({ steps }) => steps[name]).filter((step) => timeOf(step) > 0);
    const mean = (part: 'thinking' | 'turning') => done.reduce((sum, step) => sum + step[part], 0) / done.length;
    return done.length ? [{ from: start + from + 1, to: start + to + 1, thinking: mean('thinking'), turning: mean('turning') }] : [];
  });
  if (!columns.length) return null;
  const { ticks } = dateScale(solves.map(({ solve: { id, at } }, i) => ({ id, at, x: start + i + 1 })), locale);
  return { x: { from: start + 1, to: start + solves.length + 1, ticks }, y: timeScale(0, Math.max(goal, ...columns.map(timeOfColumn))), columns };
}
const timeOfColumn = ({ thinking, turning }: StepColumn) => thinking + turning;

/** How many solves took from `from` up to `to` milliseconds. Null means no limit. */
export interface Bin { from: number | null; to: number | null; count: number }
export interface Distribution { bins: Bin[]; dnfs: number; /** Eight in ten solves fall between these. */ usually: [number, number] }

const BIN_SIZES = [1, 2, 5, 10, 15, 30, 60, 300, 3_600].map((seconds) => seconds * 1_000);

/** How the latest solves are spread out, in at most 12 bins. Null under 20 solves, DNFs aside. */
export function distribution(averages: Averages, last = 100): Distribution | null {
  const from = Math.max(0, averages.solves.length - last);
  const times = averages.solves.slice(from).map((_, i) => averages.at(1, from + i)!);
  const sorted = times.filter((time) => time < Infinity).sort((a, b) => a - b);
  if (sorted.length < 20) return null;

  const [low, high] = [quantile(sorted, 0.025), quantile(sorted, 0.975)];
  const size = BIN_SIZES.find((step) => Math.floor(high / step) - Math.floor(low / step) + 1 <= 10) ?? BIN_SIZES[BIN_SIZES.length - 1];
  const [first, end] = [Math.floor(low / size) * size, (Math.floor(high / size) + 1) * size];
  const bins: Bin[] = [];
  for (let at = first; at < end; at += size) bins.push({ from: at, to: at + size, count: 0 });
  if (sorted[0] < first) bins.unshift({ from: null, to: first, count: 0 });
  if (sorted[sorted.length - 1] >= end) bins.push({ from: end, to: null, count: 0 });
  for (const time of sorted) bins.find(({ to }) => to === null || time < to)!.count++;
  return { bins, dnfs: times.length - sorted.length, usually: [quantile(sorted, 0.1), quantile(sorted, 0.9)] };
}

export interface PracticeDay {
  /** Midnight, local time. */
  date: Date;
  count: number;
  /** 0 for nothing, up to 4 for 50 or more. */
  shade: 0 | 1 | 2 | 3 | 4;
}

const SHADES = [1, 10, 25, 50];

/**
 * Practice by day, in weeks of seven, ending with this week. `done` holds every solve, and
 * anything else that counts as practice. Days still to come are left out.
 */
export function practiceDays(done: Iterable<Dated>, now: Date, { weeks = 26, firstDay = 1 }: { weeks?: number; firstDay?: 0 | 1 } = {}): PracticeDay[][] {
  const today = dayOf(now);
  const start = today - ((now.getDay() - firstDay + 7) % 7) - (weeks - 1) * 7;
  const from = startOf(start).toISOString();
  const counts = new Map<number, number>();
  for (const one of done) {
    if (one.at < from || !hasDate(one)) continue;
    const day = dayOf(new Date(one.at));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return Array.from({ length: weeks }, (_, week) => {
    const days: PracticeDay[] = [];
    for (let day = start + week * 7; day < start + week * 7 + 7 && day <= today; day++) {
      const count = counts.get(day) ?? 0;
      days.push({ date: startOf(day), count, shade: SHADES.filter((least) => count >= least).length as PracticeDay['shade'] });
    }
    return days;
  });
}
