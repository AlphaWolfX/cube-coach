import { type Hold, SOLVING_HOLD, readAlg } from '../cube/hold';
import type { Turn } from '../cube/state';
import { crossTurnsLeft } from '../cross';
import { pairName as nameOfPair } from '../f2l';
import { HANDLES, type LookTaken, caseOf, lookCase, recognise, reviewLastLayer } from '../lastlayer';
import { pairSlot } from './cases';
import { pairName, plainToSee, pllCase } from './facts';
import { holdAt } from './holds';
import { BEFORE_START_MS } from './replay';
import type { Mistake } from './mistakes';
import type { Earlier, Review, StepReview, Stretch } from './review';
import { pairTarget, targetFor } from './targets';
import type { Pause } from './timing';
import { type Told, compared, helpWords, inFull, lookWords, mistakeWords, ollLookWords, seconds, typed } from './words';

export type Topic =
  | 'cross-turns' | 'cross-stops' | 'after-cross' | 'between-pairs' | 'inside-pairs' | 'long-pair' | 'rotations'
  | 'oll-look' | 'oll-second-look' | 'oll-stops' | 'oll-extra'
  | 'pll-look' | 'pll-stops' | 'pll-extra' | 'pll-two-looks' | 'pll-line-up' | 'mistake' | 'unfinished' | 'helped';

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
  /** What happened, and what to do about it: 17 words at most. */
  text: string;
  to: Destination;
  /** Place in `Review.steps`, and the moment to open the replay at. Before 0 if it went wrong from the first turn. */
  step: number;
  at: number;
  /** The cube at that moment, and how it was held: a guess if `Holds.sure` is false. */
  state: string;
  hold: Hold;
}

/** What there is to say about one thing. */
export interface Words {
  say: string;
  /** What goes after how long it took, if that can be compared with the last solve: "between pairs". */
  short?: string;
}

interface Candidate extends Words {
  topic: Topic;
  to: Destination;
  cost: number;
  /** What's normal at this level. */
  fair: number;
  /** How surely working on it gets the time back. */
  weight: number;
  step: number;
  at: number;
}

/** Share of each step's target that may go to not turning. Filmed solvers stop for a third to a half of a solve. */
const FAIR_STOPS = { beforePair: 0.25, insidePair: 0.1, cross: 0.2, look: 0.35, algorithm: 0.1, lineUp: 0.05 };
/** Nobody finds the very shortest cross every time. */
const FAIR_CROSS_EXTRA = 1;
const USUAL_PAIR_TURNS = 8;
const LONG_PAIR_TURNS = 12;
/** Not worth naming the pair for less. */
const SLOW_SEARCH_MS = 2_000;
export const FAIR_ROTATIONS = 2;
export const ROTATION_MS = 600;
/** To see the case before the wrong algorithm starts. */
const LOOK_BACK_MS = 1_000;

/** Less than this share of a usual solve, or this long, isn't worth a sentence. */
const WORTH_SAYING = { share: 0.02, least: 300 };
const HISTORY = 12;
const PATTERN = { of: 5, atLeast: 3, factor: 1.5, firstTime: 0.5 };
/** Within this much of the best, stay with what was said last time. */
const NEARLY_AS_GOOD = 0.9;
/** Said this often in a row, it no longer gets a head start over anything else. */
const SAID_ENOUGH = 3;
/** Learning a case that was just suggested takes longer than a few solves. */
const TWO_LOOKS = { rest: 3, factor: 0.5 };

/** A stop this long has a place worth naming. */
const LONG_STOP_MS = 1_000;

const some = (count: number, thing: string) => `${count} ${thing}${count === 1 ? '' : 's'}`;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const most = <T>(list: readonly T[], size: (one: T) => number): T => list.reduce((a, b) => (size(b) > size(a) ? b : a));
const ORDER = ['first', 'second', 'third', 'last'];

type Parts = Omit<Review, 'takeaway' | 'findings'>;
type Indexed = StepReview & { index: number };
/** Something that took time at one moment of a step. */
interface Stop { step: Indexed; at: number; length: number }

/** The moment a stretch begins, which is before the first turn if that's where the solve starts. */
const beginning = ({ from, start }: Stretch) => (from ? start : BEFORE_START_MS);
/** Just before the turn that went wrong. */
export const slipMoment = ({ times }: Pick<Review, 'times'>, { slip }: Mistake): number => Math.max(BEFORE_START_MS, times[slip] - LOOK_BACK_MS);
const quartersOf = (turns: readonly Turn[]) => sum(turns.map(({ quarters }) => (quarters === 2 ? 2 : 1)));
const isTop = ({ face }: Turn) => face === 'D';
/** The pattern of an algorithm they were at after so many quarter turns of it, and whether it was only about to begin. Null if that isn't clear. */
function patternAt({ alg, id }: LookTaken, made: readonly Turn[], done: number): { text: string; isNew: boolean } | null {
  if (!alg || !id) return null;
  const it = caseOf(lookCase(id));
  const parts = alg === it.algs[0] ? HANDLES[it.id].parts.map(([text]) => text) : alg.chunks.map(({ text }) => text);
  const turns = readAlg(parts.join(' '), SOLVING_HOLD).flatMap((step) => step.turns);
  // A turn of the top to line it up isn't part of it.
  const before = made.findIndex((turn) => !isTop(turn)) - quartersOf(turns.slice(0, turns.findIndex((turn) => !isTop(turn))));
  if (made.slice(before + quartersOf(turns)).some((turn) => !isTop(turn))) return null;
  let at = before;
  for (const text of parts) {
    const end = at + quartersOf(readAlg(text, SOLVING_HOLD).flatMap((step) => step.turns));
    if (done < end) return done >= before ? { text: typed(text), isNew: at === done } : null;
    at = end;
  }
  return null;
}

/** A pair that took long to find. */
export interface Search {
  /** Places in the steps: that pair, and what went in just before it, when it could have been found. */
  step: number;
  before: number;
  length: number;
  told: Told;
}
type Searched = Pick<Review, 'steps' | 'states' | 'moves' | 'holds' | 'helped'>;

/** The one that took the longest, or of these only. Null if they were all found soon enough. One the app pointed out wasn't looked for. */
export function longestSearch({ steps, states, moves, holds, helped }: Searched, among?: readonly number[]): Search | null {
  if (helped?.includes('f2l')) return null;
  const searches = steps.flatMap((step, i): Search[] => {
    if (step.kind !== 'pair' || !step.done || step.free || step.thinking < SLOW_SEARCH_MS || among && !among.includes(i)) return [];
    const before = steps.findLastIndex(({ from, to }, k) => k < i && to === step.from && to > from);
    // After something went wrong they'd lost track of all of them.
    if (before < 0 || steps[before].kind === 'mistake') return [];
    const { from, to, kind } = steps[before];
    const isPair = kind === 'pair';
    const plain = isPair && holds.sure
      ? plainToSee(states.slice(from, to + 1), moves.filter((move) => move.from >= from && move.to <= to).map((move) => move.before), step.slot!) : null;
    const nth = isPair ? steps.slice(0, before + 1).filter((one) => one.kind === 'pair').length : 0;
    return [{ step: i, before, length: step.thinking, told: lookWords(nameOfPair(pairSlot(step.slot!)), step.thinking, nth, plain) }];
  });
  return searches.length ? most(searches, ({ length }) => length) : null;
}
/** The one lesson about looking: about the pair the takeaway is about, or else the one that took the longest. */
export const searchToShow = (review: Searched & Pick<Review, 'takeaway'>): Search | null => {
  const { takeaway } = review;
  const isAbout = takeaway?.topic === 'after-cross' || takeaway?.topic === 'between-pairs';
  return (isAbout && longestSearch(review, [takeaway.step])) || longestSearch(review);
};

/** The app showed them what to turn in this step. */
const isHelped = ({ helped = [] }: Pick<Review, 'helped'>, kind: StepReview['kind']) => kind !== 'mistake' && helped.includes(kind === 'pair' ? 'f2l' : kind);

/** Everything that cost time in this solve. `level` is the time its targets are for. */
function candidates(review: Parts, level: number): Candidate[] {
  const found: Candidate[] = [];
  const all = review.steps.map((step, index): Indexed => ({ ...step, index }));
  // Where the app showed what to turn, nobody was looking for it.
  const steps = all.filter(({ done, kind }) => done && !isHelped(review, kind));
  const cross = steps.find(({ kind }) => kind === 'cross');
  const pairs = steps.filter(({ kind, free }) => kind === 'pair' && !free);
  const onePair = pairTarget(review.steps, level);

  /** Several stops of one kind, opened at the longest. */
  const stops = (topic: Topic, to: Destination, list: readonly Stop[], fair: number, weight: number, words: (cost: number, longest: Stop) => Words) => {
    if (!list.length) return;
    const cost = sum(list.map(({ length }) => length));
    const longest = most(list, ({ length }) => length);
    found.push({ topic, to, cost, fair, weight, ...words(cost, longest), step: longest.step.index, at: longest.at });
  };
  const pausesOf = (step: Indexed, stretch: Stretch) => stretch.pauses.map((pause): Stop => ({ step, ...pause }));

  // A pair that was built along with the cross took turns too, so those can't be told apart.
  if (cross?.turns && !cross.pairs) {
    const needed = crossTurnsLeft(cross.state);
    const each = (cross.end - cross.start) / cross.turns;
    found.push({
      topic: 'cross-turns', to: 'cross', weight: 1, step: 0, at: BEFORE_START_MS,
      cost: Math.max(0, cross.turns - needed) * each, fair: FAIR_CROSS_EXTRA * each,
      say: `Your cross took ${some(cross.turns, 'turn')}. ${needed} is enough.`,
    });
  }
  if (cross) {
    stops('cross-stops', 'cross', pausesOf(cross, cross), FAIR_STOPS.cross * targetFor('cross', level), 1, (cost) => ({
      say: `You stopped for ${seconds(cost)} during the cross. Plan all four edges before your first turn.`,
    }));
  }

  const searches = pairs.map((step) => ({ step, at: step.start, length: step.thinking, first: step.from === cross?.to }));
  const [afterCross, others] = [true, false].map((first) => searches.filter((one) => Boolean(cross?.turns && one.first) === first));
  const toFind = ({ step }: Stop) => { const search = longestSearch(review, [step.index]); return search && inFull(search.told); };
  stops('after-cross', 'lookahead', afterCross, FAIR_STOPS.beforePair * onePair, 1, (cost, first) => ({
    say: toFind(first) ?? `The first pair took ${seconds(cost)} to find. Look for it while you finish the cross.`,
  }));
  stops('between-pairs', 'lookahead', others, FAIR_STOPS.beforePair * onePair * others.length, 1, (cost, longest) => ({
    short: 'between pairs', say: toFind(longest) ?? `${seconds(cost)} between pairs. Turn slower and watch for the next one.`,
  }));
  stops('inside-pairs', 'pair', pairs.flatMap((step) => pausesOf(step, step)), FAIR_STOPS.insidePair * onePair * pairs.length, 1, (_, { step, length }) => ({
    say: `You stopped for ${seconds(length)} inside ${pairName(step.slot!).replace(/^the | pair$/g, '')}. Plan the whole pair before you start.`,
  }));

  for (const step of pairs) {
    if (step.turns >= LONG_PAIR_TURNS * step.pairs) {
      const usual = USUAL_PAIR_TURNS * step.pairs;
      const which = step.pairs > 1 ? `Your ${step.pairs} pairs at once` : pairName(step.slot!).replace('the', 'The');
      found.push({
        topic: 'long-pair', to: 'pair', fair: 0, weight: 0.8, step: step.index, at: beginning(step),
        cost: (step.turns - usual) * (step.turning / step.turns), say: `${which} took ${step.turns} turns. About ${usual} is usual.`,
      });
    }
  }
  const rotations = sum(pairs.map((step) => step.rotations ?? 0));
  if (rotations > FAIR_ROTATIONS) {
    const step = most(pairs, (one) => one.rotations ?? 0);
    found.push({
      topic: 'rotations', to: 'pair', cost: rotations * ROTATION_MS, fair: FAIR_ROTATIONS * ROTATION_MS, weight: 0.7,
      step: step.index, at: beginning(step),
      say: `You turned the whole cube ${rotations} times. Fill the back slots where they are.`,
    });
  }

  for (const kind of ['oll', 'pll'] as const) {
    const step = steps.find((one) => one.kind === kind);
    if (!step?.turns) continue;
    const name = kind.toUpperCase();
    const target = targetFor(kind, level);
    const [miss] = step.misses;
    if (miss) {
      const cost = sum(step.misses.map(({ start, end }) => end - start));
      found.push({
        topic: `${kind}-extra`, to: kind, cost, fair: 0, weight: 1, step: step.index, at: Math.max(beginning(step), miss.start - LOOK_BACK_MS),
        say: `An extra ${name} algorithm cost ${seconds(cost)}. ${kind === 'oll' ? 'Check which way the shape points first.' : 'Match the side colors first.'}`,
      });
    }
    const looks = step.looks.map((look): Stop => ({ step, at: look.start, length: look.thinking }));
    if (kind === 'oll') {
      // What there is to see before the second look only shows once the edges are done.
      const fair = (FAIR_STOPS.look * target) / Math.max(1, looks.length);
      looks.slice(0, 2).forEach((look, i) => stops(i ? 'oll-second-look' : 'oll-look', kind, i ? looks.slice(1) : [look], fair, 0.9, (cost) => ({
        say: inFull(ollLookWords(i, cost)), short: i ? 'looking at the corners' : 'looking at OLL',
      })));
    } else {
      stops('pll-look', kind, looks, FAIR_STOPS.look * target, 0.9, (cost) => ({
        say: `You looked at PLL for ${seconds(cost)}. Two sides are enough to tell which it is.`, short: 'looking at PLL',
      }));
    }
    const made = review.turns.slice(step.from, step.to);
    const ways = reviewLastLayer({ start: step.state, turns: made, times: review.times.slice(step.from, step.to), since: step.start })?.[kind];
    // Stopping before the next try is part of what the last one cost.
    const stuck = step.looks.flatMap((look) => pausesOf(step, look)).filter(({ at }) => !step.misses.some(({ start, end }) => at >= start && at < end));
    stops(`${kind}-stops`, kind, stuck, FAIR_STOPS.algorithm * target, 0.9, (cost, { at, length }) => {
      const done = review.times.findLastIndex((time) => time <= at) + 1 - step.from;
      const way = ways?.looks.find(({ from, to }) => from < done && done < to);
      const pattern = way && length >= LONG_STOP_MS ? patternAt(way, made.slice(way.from, way.to), done - way.from) : null;
      return {
        say: pattern ? `You stopped ${seconds(length)} ${pattern.isNew ? 'before' : 'inside'} (${pattern.text}).`
          : `You stopped for ${seconds(cost)} partway through ${name}. Repeat it slowly until it flows.`,
      };
    });
    if (step.lineUp) {
      stops('pll-line-up', kind, [{ step, at: step.lineUp.start, length: step.lineUp.thinking }], FAIR_STOPS.lineUp * target, 0.9, (cost) => ({
        say: `You stopped for ${seconds(cost)} before the last turn. Follow one corner as PLL finishes.`,
      }));
    }
    if (kind === 'pll' && step.looks.length === 2 && !step.misses.length) {
      const cost = step.looks[1].end - step.looks[1].start;
      // Learning one case only helps when it comes up again, about one solve in 18.
      if (ways) found.push({
        topic: 'pll-two-looks', to: 'pll', cost, fair: 0, weight: 0.5, step: step.index, at: beginning(step),
        // They knew the right one, and did it from a side where it doesn't do it all.
        say: ways.looks[0].id === ways.case ? `One ${ways.case} perm was enough. Held right, it saves ${seconds(cost)}.` : `${ways.case} in two looks. One algorithm saves ${seconds(cost)}.`,
      });
    }
  }

  const mistakes = steps.flatMap(({ mistake, ...step }) => (mistake ? [{ ...step, mistake }] : []));
  if (mistakes.length) {
    const worst = most(mistakes, ({ start, end }) => end - start);
    found.push({
      topic: 'mistake', to: worst.mistake.during, cost: worst.end - worst.start, fair: 0, weight: 1, step: worst.index,
      at: slipMoment(review, worst.mistake), say: mistakeWords(worst),
    });
  }

  const last = all[all.length - 1];
  if (last?.kind === 'mistake' && !last.done) {
    const mistake = last.mistake!;
    found.push({
      topic: 'unfinished', to: mistake.during, cost: last.end - last.start, fair: 0, weight: 1, step: last.index,
      at: slipMoment(review, mistake), say: mistakeWords({ ...last, mistake }),
    });
  } else if (last && !last.done && last.kind !== 'cross' && last.kind !== 'mistake' && !isHelped(review, last.kind)) {
    const cost = last.end - last.start;
    const where = last.kind === 'pair' ? `the ${ORDER[steps.filter(({ kind }) => kind === 'pair').length]} pair` : last.kind.toUpperCase();
    found.push({
      topic: 'unfinished', to: last.kind, cost, fair: last.kind === 'pair' ? onePair : targetFor(last.kind, level), weight: 1,
      step: last.index, at: beginning(last),
      say: `You stopped at ${where} after ${seconds(cost)}. ${last.kind === 'pair' ? 'Work that pair out' : 'Go through that case'} slowly.`,
    });
  }

  for (const step of all) {
    if (step.kind !== 'oll' && step.kind !== 'pll' || !isHelped(review, step.kind)) continue;
    const reading = recognise(step.state);
    if (!('case' in reading)) continue;
    found.push({ topic: 'helped', to: step.kind, cost: step.end - step.start, fair: 0, weight: 1, step: step.index, at: beginning(step), say: helpWords(reading.case.id) });
  }
  return found;
}

/** What this solver manages in the best third of recent solves; null if there are too few. */
function ownBest(topic: Topic, history: readonly Earlier[]): number | null {
  const costs = history.slice(0, HISTORY).flatMap(({ findings }) => findings.filter((one) => one.topic === topic).map(({ cost }) => cost));
  return costs.length < 5 ? null : costs.sort((a, b) => a - b)[Math.floor(costs.length / 3)];
}

/** How many solves in a row, up to the last one, were given this takeaway. */
function saidInARow(topic: Topic, history: readonly Earlier[]): number {
  const other = history.findIndex(({ takeaway }) => takeaway?.topic !== topic);
  return other < 0 ? history.length : other;
}

/** 1.5 if it keeps happening, 0.5 if it hardly ever does. */
function pattern({ topic, step }: Candidate, { steps }: Parts, history: readonly Earlier[], bar: number): number {
  if (topic === 'pll-two-looks') {
    // A different case each time, so it isn't one habit. Once is enough for each, and not every solve.
    const again = history.slice(0, HISTORY).some(({ takeaway }, i) => takeaway?.topic === topic
      && (i < TWO_LOOKS.rest || pllCase(takeaway.state) === pllCase(steps[step].state)));
    return again ? TWO_LOOKS.factor : 1;
  }
  // The biggest loss of a solve is what it's about, however rare it is.
  if (topic === 'mistake') return PATTERN.factor;
  const recent = history.slice(0, PATTERN.of);
  const often = recent.filter(({ findings }) => findings.some((one) => one.topic === topic && one.saving >= bar)).length;
  if (often >= PATTERN.atLeast) return saidInARow(topic, history) < SAID_ENOUGH ? PATTERN.factor : 1;
  return recent.length === PATTERN.of && !often ? PATTERN.firstTime : 1;
}

/**
 * Chooses the one thing to say: where most time can be won back, compared with what's fair at
 * this level or what this solver often manages, whichever is quicker. Something that keeps
 * happening counts for more than something new. A solve that was given up is about the step
 * where that happened, if it took long. Null if nothing cost enough to be worth a sentence.
 * `history` is recent solves, newest first.
 */
export function findTakeaway(
  review: Parts, level: number, history: readonly Earlier[],
): { takeaway: Takeaway | null; findings: Finding[] } {
  const all = candidates(review, level)
    .map((one) => ({ ...one, saving: one.cost - Math.min(one.fair, ownBest(one.topic, history) ?? Infinity) }));
  const findings = all.map(({ topic, cost, saving }) => ({ topic, cost, saving }));

  const bar = Math.max(WORTH_SAYING.least, WORTH_SAYING.share * level);
  const enough = review.steps.filter(({ done }) => done).length >= 2;
  const worth = all.filter(({ topic, saving }) => topic === 'helped' || saving >= bar && (enough || topic === 'unfinished'));
  if (!worth.length) return { takeaway: null, findings };

  const value = (one: (typeof all)[number]) => one.saving * one.weight * pattern(one, review, history, bar);
  const last = history[0]?.takeaway;
  // What they needed help with is what to practise now, whatever else there was.
  const needed = worth.filter(({ topic }) => topic === 'helped');
  const first = needed.length ? most(needed, ({ cost }) => cost) : worth.find(({ topic }) => topic === 'unfinished');
  let chosen = first ?? most(worth, value);
  const again = worth.find(({ topic }) => topic === last?.topic);
  if (again && !first && saidInARow(again.topic, history) < SAID_ENOUGH && value(again) >= NEARLY_AS_GOOD * value(chosen)) chosen = again;

  const { topic, cost, saving, to, step, at } = chosen;
  return {
    takeaway: {
      topic, cost, saving, to, step, at,
      text: compared(chosen, cost, last?.topic === topic ? last : null),
      state: review.states[review.times.filter((time) => time <= at).length], hold: holdAt(review.moves, at),
    },
    findings,
  };
}
