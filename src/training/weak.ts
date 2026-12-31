import { crossItem, crossLevel } from './crosses';
import { dayOf } from './days';
import { type Focus, focusOn } from './focus';
import type { Facts } from './session';
import { type Spot, type WeakSpot, everySpot, progressText, rotationSpot, spotTarget, weakSpots } from './targets';
import { BACK_SLOTS, type ItemId, kindOf } from './types';

/** An easy cross, then the first pair without stopping. */
export const LOOK_FIRST: ItemId = 'look:first';
/** The cross is done: all four pairs without stopping. */
export const LOOK_PAIRS: ItemId = 'look:pairs';
/** The same slowly, with the eyes on the next pair: see `Ahead`. Goes at `look:quiz`, which it replaced, are still in some logs. */
export const LOOK_AHEAD: ItemId = 'look:ahead';

/** The same few cases stop teaching anything after this many goes. */
const MOST_CASES_GOES = 8;
const MOST_GOES = 10;
const CASES = 2;
/** The same thing every day gets stale, so besides the worst, those that cost at least this much of it take turns. */
const WORTH_TURNS = 1 / 4;
/** A reason is given again after this long, or as soon as there's news. */
const SAID_DAYS = 14;
const LOOK_BACK = 20;
/** Over the target by less than this part of it may be chance, and isn't practised. */
const WORTH = 0.05;
/** Over by less than this, a short go at it will do. */
const SLIGHT = 0.1;

/** What to practise for a weak point. `items` gives the cases for that many goes, or the one thing they're all about. */
export interface Exercise {
  spot: Spot;
  why: string;
  first: ItemId;
  most: number;
  items: (goes: number) => readonly ItemId[];
  /** The other half of it, if it comes in two. */
  then?: ItemId;
  /** The cases it's about, one after the other, each to its target. */
  focus?: readonly Focus[];
  /** What it loses in an average solve, in milliseconds. */
  costMs: number;
  /** How far the whole step is over what it may take. Left out when it's about a case or two that go wrong or take a detour, whatever the step takes. */
  overMs?: number;
  /** A short go at it will do: it's about a case or two and not a whole step, or it's hardly over. */
  brief?: boolean;
  /** It's what the week is about. */
  ofWeek?: boolean;
}

/** A weak point before anything is said about it. */
type Point = Omit<Exercise, 'why'> & { from: WeakSpot };

/**
 * Everything that loses time against the target and can be practised, the costliest first: a step that's over what it
 * may take, and within the last layer and the pairs the cases that go wrong or take a detour, whatever the step takes.
 * A case that went well enough in practice rests until a solve shows how it goes now.
 */
export function weakPoints(facts: Facts): Point[] {
  const { reports, goalMs, attempts } = facts;
  const before = attempts.filter(({ at }) => at < facts.began);
  const spots = weakSpots(reports, goalMs);
  return [...spots.flatMap((from): Point[] => {
    const { spot } = from;
    const target = spotTarget(spot, goalMs);
    const over = from.over >= WORTH * target ? from.over : 0;
    const whole = (more: Omit<Point, 'spot' | 'costMs' | 'from'>): Point[] => (over ? [{ ...more, spot, from, costMs: over, overMs: over, ...(over < SLIGHT * target && { brief: true }) }] : []);
    const same = (item: ItemId) => ({ first: item, most: MOST_GOES, items: () => [item] });
    const about = (focus: readonly Focus[], costMs: number): Point[] => (focus.length
      ? [{ spot, from, first: focus[0].item, most: MOST_CASES_GOES * focus.length, items: () => focus.map(({ item }) => item), focus, costMs, ...(over ? { overMs: over } : { brief: true }), ...(over && over < SLIGHT * target && { brief: true }) }] : []);
    const sum = (focus: readonly Focus[]) => focus.reduce((all, { costMs }) => all + costMs, 0);

    switch (spot) {
      case 'cross': return whole(same(crossItem(crossLevel(before).turns)));
      // First to see the next pair, then to go on without stopping. Single pairs don't teach either.
      // The one place that says what's practised for the pauses between pairs.
      case 'finding': {
        const wasAhead = before.findLast(({ item }) => item === LOOK_AHEAD || item === LOOK_PAIRS)?.item === LOOK_AHEAD;
        return whole(wasAhead ? { ...same(LOOK_PAIRS), then: LOOK_AHEAD } : { ...same(LOOK_AHEAD), then: LOOK_PAIRS });
      }
      // Pairs that take long to find aren't practised one at a time: that's what looking ahead is for.
      case 'pairs': {
        const cases = casesOf('f2l', facts).filter(({ trouble, rests }) => !rests && (trouble === 'turns' || trouble === 'turning'));
        const detours = cases.filter(({ trouble }) => trouble === 'turns').slice(0, CASES);
        return over ? about(cases.slice(0, CASES), over) : about(detours, sum(detours));
      }
      // A new case is a part of its own. Going wrong is in none of the step's time, so that comes on top.
      default: {
        const cases = casesOf(spot, facts).filter(({ trouble, rests }) => trouble !== 'new' && !rests);
        const wrong = cases.filter(({ trouble }) => trouble === 'wrong');
        return over ? about(cases.slice(0, CASES), over + sum(wrong)) : about(wrong.slice(0, CASES), sum(wrong));
      }
    }
  }), ...turning(reports, goalMs, spots)].sort((a, b) => b.costMs - a.costMs);
}

/** Turning the cube is a weak point of its own from this much of what the pairs are over. */
const MUCH_OF_PAIRS = 0.5;

/**
 * Turning the whole cube during the pairs, if a gyro saw it done more than is fair. Its seconds are inside what finding
 * and turning the pairs take. Where those are over by much more than it costs, it's a short go beside them, so that
 * it never takes the place of what costs most. Where it's much of what they're over, or they're fine, it's a weak
 * point like any step, with the back slots as its exercise: looking ahead alone doesn't end it.
 */
function turning(reports: Facts['reports'], goalMs: number, spots: readonly WeakSpot[]): Point[] {
  const from = rotationSpot(reports);
  const target = spotTarget('rotations', goalMs);
  if (!from || from.over < WORTH * target) return [];
  const pairsOver = Math.max(0, ...spots.filter(({ spot }) => spot === 'finding' || spot === 'pairs').map(({ over }) => over));
  const beside = from.over < MUCH_OF_PAIRS * pairsOver;
  return [{ spot: 'rotations', from, first: BACK_SLOTS, most: MOST_GOES, items: () => [BACK_SLOTS], costMs: from.over, ...(beside ? { brief: true } : { overMs: from.over }) }];
}

/**
 * The weak points to work on in one session, in the order they come, each with its part of the time there is for them
 * and its rank: 0 for the one that matters most. What the week is about leads, or else what costs the most. One more takes
 * turns with the others that are worth it, so that nothing gets stale. And a case that goes wrong gets a short go besides:
 * that's quickly put right.
 */
export function todaysWeak(facts: Facts): { exercise: Exercise; part: number; rank: number }[] {
  const { week, spots = [] } = facts;
  const points = weakPoints(facts);
  const isFix = ({ trouble }: Focus) => trouble === 'wrong' || trouble === 'turns';
  /** A short go at the cases of a point that go wrong or take a detour, and nothing else of it. */
  const fixOf = (point: Point, only?: ItemId): Point | null => {
    // Turning the cube, beside the pairs it happens in: that's a short go as it is.
    if (!point.focus) return point.brief && point.overMs === undefined && !only ? point : null;
    const focus = (point.focus ?? []).filter((one) => isFix(one) && (!only || one.item === only)).slice(0, CASES);
    const { overMs, ...rest } = point;
    return focus.length ? { ...rest, focus, first: focus[0].item, most: MOST_CASES_GOES * focus.length, items: () => focus.map(({ item }) => item), costMs: focus.reduce((sum, { costMs }) => sum + costMs, 0), brief: true } : null;
  };

  // What the week is about, for as long as there's something to do about it: a step, or the one case that keeps going wrong.
  let lead: Point | null = null;
  if (week?.item) {
    const kind = kindOf(week.item);
    const focus = kind === 'oll' || kind === 'pll' ? casesOf(kind, facts).filter(({ item, trouble, rests }) => item === week.item && trouble === 'wrong' && !rests) : [];
    const from = weakSpots(facts.reports, facts.goalMs).find(({ spot }) => spot === week.spot);
    if (from && focus.length) lead = { spot: week.spot, from, focus, first: week.item, most: MOST_CASES_GOES, items: () => [week.item!], costMs: focus[0].costMs, brief: true };
  } else if (week) lead = points.find(({ spot }) => spot === week.spot) ?? null;

  // Two whole steps at most: the week's or the costliest, and one more, which takes turns with the others that are worth it.
  const steps = points.filter(({ overMs }) => overMs !== undefined);
  const main = lead?.overMs !== undefined ? lead : steps.find((point) => point.spot !== lead?.spot) ?? null;
  const lastOn = (spot: Spot) => spots.findLast((one) => one.spot === spot && one.at < facts.began)?.at ?? '';
  const inTurn = (some: readonly Point[]) => some.filter(({ costMs }) => costMs >= WORTH_TURNS * Math.max(...some.map((one) => one.costMs), main?.costMs ?? 0))
    .toSorted((a, b) => (lastOn(a.spot) < lastOn(b.spot) ? -1 : lastOn(a.spot) > lastOn(b.spot) ? 1 : b.costMs - a.costMs));
  const [second = null] = inTurn(steps.filter((point) => point !== main && point.spot !== lead?.spot));
  const mains = [main, second].filter((point): point is Point => !!point);
  // And one short go: the week's case, or else a case that goes wrong or takes a detour. These take turns as well.
  const taken = new Set([lead?.spot, ...mains.map(({ spot }) => spot)]);
  const fixes = points.filter(({ spot }) => !taken.has(spot)).flatMap((point) => fixOf(point) ?? []);
  const short = lead && lead.overMs === undefined ? lead : fixes.toSorted((a, b) => (lastOn(a.spot) < lastOn(b.spot) ? -1 : lastOn(a.spot) > lastOn(b.spot) ? 1 : b.costMs - a.costMs))[0] ?? null;
  if (!mains.length && !short) return [];

  // The time goes by what each costs. A short one, and a step that's only a little over, take little of it.
  const briefs = mains.filter(({ brief }) => brief).length + (short ? 1 : 0);
  const total = mains.reduce((sum, { costMs, brief }) => sum + (brief ? 0 : costMs), 0);
  const part = (point: Point) => (point.brief ? 0 : (1 - (briefs - (short ? 1 : 0)) * BRIEF_PART - (short ? SHORT_PART : 0)) * (point.costMs / total));
  // It begins with what the week is about, or else with the cross for whoever is to practise it: that's where a solve begins.
  const crossFirst = (some: readonly Point[]) => some.toSorted((a, b) => Number(b.spot === 'cross') - Number(a.spot === 'cross'));
  const order = lead ? [lead, ...crossFirst(mains.filter((point) => point !== lead))] : crossFirst(mains);
  const all = [...order, ...(short && short !== lead ? [short] : [])];
  // With too little time for all of them, what the week is about and what costs the most are the last to go.
  const rank = (point: Point) => (point === lead ? 0 : point === main ? 1 : point === second ? 2 : 3);
  const say = (point: Point): Exercise => {
    const { from, ...exercise } = point;
    return { ...exercise, why: whyOf(point, facts), ...(point === lead && { ofWeek: true }) };
  };
  return all.map((point) => ({ exercise: say(point), part: part(point), rank: rank(point) }));
}

/** How much of the time for weak points a short one takes at most. */
const BRIEF_PART = 1 / 4;
/** And a short go at a case or two. */
const SHORT_PART = 0.15;

/** The cases of a step that cost time, the costliest first. */
export function casesOf(kind: 'f2l' | 'oll' | 'pll', facts: Facts): Focus[] {
  const { catalogue, attempts, skills, goalMs, reports, records } = facts;
  const knows = facts.knows ?? new Set<ItemId>();
  // The new thing of the day is a part of its own: no need to drill it besides.
  return focusOn(kind, { catalogue, attempts, reports, skills, records, knows, goalMs, ...(facts.held && { held: facts.held }) }).filter(({ item }) => item !== facts.fresh);
}

/** What's said before a weak point: for a step the reason the first time and then what got better, for a case what goes wrong. */
function whyOf({ from, focus, brief }: Point, facts: Facts): string {
  const wrong = focus?.find(({ trouble }) => trouble === 'wrong');
  const name = wrong && facts.catalogue.find(({ id }) => id === wrong.item)?.name;
  if (brief && focus) return wrong?.figure && name ? `${name} went wrong ${wrong.figure.value} of the last ${wrong.figure.of} times.` : '';
  return whatToSay(from, facts);
}

/** The reason the first time, and after that only what got better. Works out again what was said at each block before. */
function whatToSay(now: WeakSpot, { reports, spots = [], goalMs, now: today }: Facts): string {
  const same = ({ spot }: { spot: Spot }) => spot === now.spot;
  let said: { name: string; value: number; day: number } | null = null;
  let text = '';
  for (const at of [...spots.filter(same).slice(-LOOK_BACK).map((earlier) => earlier.at), null]) {
    const then = at === null ? now : everySpot(reports.filter((solve) => solve.at < at), goalMs).find(same);
    if (!then) continue;
    const { name, value } = then.figure;
    const day = dayOf(at ?? today);
    text = !said || said.name !== name || day - said.day >= SAID_DAYS ? then.why : progressText(then, said.value);
    if (text) said = { name, value, day };
  }
  return text;
}
