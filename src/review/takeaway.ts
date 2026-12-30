import type { Hold } from '../cube/hold';
import { pairName, stillPieces } from './facts';
import type { Review, StepReview } from './review';
import { targetFor } from './targets';
import { total } from './timing';

export type Topic =
  | 'cross-turns' | 'cross-stops' | 'after-cross' | 'between-pairs' | 'inside-pairs' | 'long-pair' | 'pair-undone' | 'rotations'
  | 'oll-look' | 'oll-stops' | 'oll-extra' | 'pll-look' | 'pll-stops' | 'pll-extra' | 'pll-two-looks';

/** Where in the app to work on it. */
export type Destination = 'cross' | 'pair' | 'oll' | 'pll' | 'lookahead';

/** Something that cost time, whether or not it's worth mentioning. */
export interface Finding {
  topic: Topic;
  /** Milliseconds it took. */
  cost: number;
  /** Milliseconds there were to win: what it took, less what's fair or what this solver often manages. */
  saving: number;
}

/** The one thing to say about a solve. */
export interface Takeaway extends Finding {
  /** One sentence of 16 words at most. */
  text: string;
  to: Destination;
  /** Place in `Review.steps`, and the moment to open the replay at. */
  step: number;
  at: number;
  /** The cube at that moment, and how it was held: a guess if `Holds.sure` is false. */
  state: string;
  hold: Hold;
}

interface Candidate {
  topic: Topic;
  to: Destination;
  cost: number;
  /** What's normal at this level. */
  fair: number;
  /** How surely working on it gets the time back. */
  weight: number;
  text: string;
  step: number;
  at: number;
}

/** Share of each step's target that may go to not turning. Filmed solvers stop for a third to a half of a solve. */
const FAIR_STOPS = { beforePair: 0.25, insidePair: 0.1, cross: 0.2, look: 0.35, algorithm: 0.1 };
/** No cross needs more: checked for all 190,080. */
const MOST_CROSS_TURNS = 8;
const USUAL_PAIR_TURNS = 8;
const LONG_PAIR_TURNS = 12;
/** Not worth naming the pair for less. */
const SLOW_SEARCH_MS = 2_000;
const FAIR_ROTATIONS = 2;
const ROTATION_MS = 600;

const WORTH_SAYING_MS = 1_000;
/** Less than this is no stop at all. */
const NOTICEABLE_MS = 500;
/** To see the case before the wrong algorithm starts. */
const LOOK_BACK_MS = 1_000;
const HISTORY = 12;
const PATTERN = { of: 5, atLeast: 3, factor: 1.5, firstTime: 0.5 };
/** Within this much of the best, stay with what was said last time. */
const NEARLY_AS_GOOD = 0.9;

const seconds = (ms: number) => `${(ms / 1_000).toFixed(1)} s`;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** The slowest search is worth showing if that pair could have been seen coming, or if it took most of the time. */
function searchText({ states, steps }: Pick<Review, 'steps' | 'states'>, pairs: readonly StepReview[], cost: number): string {
  const slowest = pairs.reduce((a, b) => (b.thinking > a.thinking ? b : a));
  const before = steps.findLast((step) => step.to <= slowest.from && step.to > step.from);
  const search = `Finding ${pairName(slowest.slot!)} took ${seconds(slowest.thinking)}`;
  if (before?.kind === 'pair' && slowest.thinking >= SLOW_SEARCH_MS) {
    const { corner, edge } = stillPieces(states.slice(before.from, before.to + 1), slowest.slot!);
    const still = corner && edge ? 'pieces' : corner ? 'corner' : edge ? 'edge' : null;
    if (still) return `${search}, but its ${still} never moved during the pair before.`;
    if (slowest.thinking * 2 > cost) return `${search}: spot it while you finish the pair before.`;
  }
  return `You stopped for ${seconds(cost)} between pairs: turn slower and watch for the next one.`;
}

/** Everything that cost time in this solve. `level` is the time its targets are for. */
function candidates(review: Pick<Review, 'steps' | 'states'>, level: number): Candidate[] {
  const found: Candidate[] = [];
  const steps = review.steps.map((step, index) => ({ ...step, index })).filter(({ done }) => done);
  type Indexed = (typeof steps)[number];
  const cross = steps[0];
  const pairs = steps.filter(({ kind, free }) => kind === 'pair' && !free);
  const target = (kind: StepReview['kind']) => targetFor(kind, level, pairs.length);

  /** Several stops of one kind, opened at the longest. */
  const stops = (
    topic: Topic, to: Destination, list: { step: Indexed; at: number; length: number }[],
    fair: number, weight: number, text: (cost: number) => string,
  ) => {
    if (!list.length) return;
    const cost = sum(list.map(({ length }) => length));
    const longest = list.reduce((a, b) => (b.length > a.length ? b : a));
    found.push({ topic, to, cost, fair, weight, text: text(cost), step: longest.step.index, at: longest.at });
  };
  const thinkingOf = (step: Indexed) => ({ step, at: step.start, length: step.thinking });
  const pausesOf = (list: Indexed[]) => list.flatMap((step) => step.pauses.map((pause) => ({ step, ...pause })));

  if (cross) {
    found.push({
      topic: 'cross-turns', to: 'cross', weight: 1, fair: 0, step: 0, at: 0,
      cost: Math.max(0, cross.turns - MOST_CROSS_TURNS) * ((cross.end - cross.start) / Math.max(1, cross.turns)),
      text: `Your cross took ${cross.turns} turns; every cross can be done in ${MOST_CROSS_TURNS} or fewer.`,
    });
    stops('cross-stops', 'cross', pausesOf([cross]), FAIR_STOPS.cross * target('cross'), 1,
      (cost) => `You stopped for ${seconds(cost)} during the cross: plan all four edges before your first turn.`);
  }

  // Practice can start with the cross already done, and then nothing comes after it.
  const [afterCross, others] = cross?.turns ? [pairs.slice(0, 1), pairs.slice(1)] : [[], pairs];
  stops('after-cross', 'lookahead', afterCross.map(thinkingOf), FAIR_STOPS.beforePair * target('pair'), 1,
    (cost) => `You stopped for ${seconds(cost)} after the cross: find a pair while you finish it.`);
  stops('between-pairs', 'lookahead', others.map(thinkingOf), FAIR_STOPS.beforePair * target('pair') * others.length, 1,
    (cost) => searchText(review, others, cost));
  stops('inside-pairs', 'pair', pausesOf(pairs), FAIR_STOPS.insidePair * target('pair') * pairs.length, 1,
    (cost) => `You stopped for ${seconds(cost)} in the middle of pairs: plan each one before starting it.`);

  for (const step of pairs) {
    const at = { step: step.index, at: step.start };
    if (step.redone) {
      found.push({
        ...at, topic: 'pair-undone', to: 'pair', cost: step.end - step.start, fair: 0, weight: 1,
        text: `Taking ${pairName(step.slot!)} back out cost ${seconds(step.end - step.start)}: open an empty slot instead.`,
      });
    } else if (step.turns >= LONG_PAIR_TURNS) {
      found.push({
        ...at, topic: 'long-pair', to: 'pair', fair: 0, weight: 0.8,
        cost: (step.turns - USUAL_PAIR_TURNS) * (step.turning / step.turns),
        text: `${pairName(step.slot!).replace('the', 'The')} took ${step.turns} turns; about ${USUAL_PAIR_TURNS} is usual.`,
      });
    }
  }
  const rotations = sum(pairs.map((step) => step.rotations ?? 0));
  if (rotations) {
    const most = pairs.reduce((a, b) => ((b.rotations ?? 0) > (a.rotations ?? 0) ? b : a));
    found.push({
      topic: 'rotations', to: 'pair', cost: rotations * ROTATION_MS, fair: FAIR_ROTATIONS * ROTATION_MS, weight: 0.7,
      text: `You turned the whole cube ${rotations} times during F2L: try filling back slots where they are.`,
      step: most.index, at: most.start,
    });
  }

  for (const kind of ['oll', 'pll'] as const) {
    const step = steps.find((one) => one.kind === kind);
    if (!step?.looks.length) continue;
    const name = kind.toUpperCase();
    const [miss] = step.misses;
    if (miss) {
      const cost = sum(step.misses.map(({ start, end }) => end - start));
      found.push({
        topic: `${kind}-extra`, to: kind, cost, fair: 0, weight: 1, step: step.index, at: Math.max(step.start, miss.start - LOOK_BACK_MS),
        text: kind === 'oll' ? `An extra OLL algorithm cost ${seconds(cost)}: check which way the shape points before you start.`
          : miss.broke ? `PLL went wrong partway and cost ${seconds(cost)}: repeat it slowly until your hands know it.`
            : `An extra PLL algorithm cost ${seconds(cost)}: match the side colours before you start.`,
      });
    }
    const looks = step.looks.map((look) => ({ step, at: look.start, length: look.thinking }));
    stops(`${kind}-look`, kind, looks, FAIR_STOPS.look * target(kind), 0.9, (cost) => (kind === 'oll'
      ? `You looked at OLL for ${seconds(cost)}: watch yellow as the last pair goes in.`
      : `You looked at PLL for ${seconds(cost)}: two sides are enough to tell which it is.`));
    // Stopping before the next try is part of what the last one cost.
    const stuck = step.looks.flatMap(({ pauses }) => pauses)
      .filter(({ at }) => !step.misses.some(({ start, end }) => at >= start && at < end));
    stops(`${kind}-stops`, kind, stuck.map((pause) => ({ step, ...pause })),
      FAIR_STOPS.algorithm * target(kind), 0.9,
      (cost) => `You stopped for ${seconds(cost)} partway through ${name}: repeat it slowly until it flows.`);
    if (kind === 'pll' && step.looks.length === 2 && !step.misses.length) {
      const [, second] = step.looks;
      const cost = second.end - second.start;
      // Learning one case only helps when it comes up again, about one solve in 18.
      found.push({
        topic: 'pll-two-looks', to: 'pll', cost, fair: 0, weight: 0.5, step: step.index, at: step.start,
        text: `This PLL took two looks; learning it whole would save about ${seconds(cost)}.`,
      });
    }
  }
  return found;
}

/** What this solver manages in the best third of recent solves; null if there are too few. */
function ownBest(topic: Topic, history: readonly Review[]): number | null {
  const costs = history.slice(0, HISTORY).flatMap(({ findings }) => findings.filter((one) => one.topic === topic).map(({ cost }) => cost));
  return costs.length < 5 ? null : costs.sort((a, b) => a - b)[Math.floor(costs.length / 3)];
}

/** 1.5 if it keeps happening, 0.5 if it hardly ever does. */
function pattern(topic: Topic, history: readonly Review[]): number {
  // A different case each time, so it isn't one habit.
  if (topic === 'pll-two-looks') return 1;
  const recent = history.slice(0, PATTERN.of);
  const often = recent.filter(({ findings }) => findings.some((one) => one.topic === topic && one.saving >= WORTH_SAYING_MS)).length;
  if (often >= PATTERN.atLeast) return PATTERN.factor;
  return recent.length === PATTERN.of && !often ? PATTERN.firstTime : 1;
}

/**
 * Chooses the one thing to say: where most time can be won back, compared with what's fair at
 * this level or what this solver often manages, whichever is quicker. Something that keeps
 * happening counts for more than something new. `history` is recent solves, newest first.
 */
export function findTakeaway(
  review: Omit<Review, 'takeaway' | 'findings'>, level: number, history: readonly Review[],
): { takeaway: Takeaway | null; findings: Finding[] } {
  const all = candidates(review, level)
    .map((one) => ({ ...one, saving: one.cost - Math.min(one.fair, ownBest(one.topic, history) ?? Infinity) }));
  const findings = all.map(({ topic, cost, saving }) => ({ topic, cost, saving }));
  if (review.steps.filter(({ done }) => done).length < 2) return { takeaway: null, findings };

  const value = ({ topic, saving, weight }: (typeof all)[number]) => saving * weight * pattern(topic, history);
  const best = (list: typeof all) => list.reduce<(typeof all)[number] | null>((a, b) => (a && value(a) >= value(b) ? a : b), null);
  const worth = all.filter(({ saving }) => saving >= WORTH_SAYING_MS);
  let chosen = best(worth);
  const again = worth.find(({ topic }) => topic === history[0]?.takeaway?.topic);
  if (chosen && again && value(again) >= NEARLY_AS_GOOD * value(chosen)) chosen = again;
  if (!chosen) {
    // Nothing stands out. Stopping between pairs is where most time goes at any level, unless it went well.
    const noticeable = all.filter(({ cost }) => cost >= NOTICEABLE_MS).sort((a, b) => b.saving - a.saving);
    chosen = noticeable.find(({ topic, saving }) => topic === 'between-pairs' && saving > 0) ?? noticeable[0] ?? null;
  }
  if (!chosen) return { takeaway: null, findings };

  const { topic, cost, saving, text, to, step, at } = chosen;
  const turned = review.times.filter((time) => time <= at).length;
  return {
    takeaway: { topic, cost, saving, text, to, step, at, state: review.states[at > 0 ? turned : 0], hold: review.holds.at(at) },
    findings,
  };
}
