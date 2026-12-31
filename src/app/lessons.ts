import { reviewCross } from '../cross';
import { type AlgStep, type Hold, readAlg } from '../cube/hold';
import { type Face, type Turn, formatTurns } from '../cube/state';
import { type Slot, caseOf as pairCaseOf, chooseNext, crossDone, rankPairs, readPairs, reviewPair, upright, waysToSolve } from '../f2l';
import {
  type Case, type LookTaken, PLL, type Suggestion, caseOf, f2lSolved, handTurns, lookCase, matchAlg, nameOf, nameOfWay, nameWay, readChunks, recognise,
  reviewLastLayer, suggestion, trackName,
} from '../lastlayer';
import { type Mistake, type Review, type Span, type StepReview, type Takeaway, type Topic, likeliest, mistakeWords, pairSlot } from '../review';
import { SLOTS, plainToSee } from '../review/facts';
import { type Search, searchToShow } from '../review/takeaway';
import { apart, helpWords, ollLookWords, seconds, typed } from '../review/words';
import type { ItemId } from '../training';
import type { Highlight } from '../view3d';
import type { AheadStart } from './ahead';
import { type Bite, bitesFor, bitesOf } from './bites';
import { type Preferred, itemOf } from './coaches';
import { CROSS_PIECES, type Walk, countOf, crossPlan, crossStory, lookByLook, pairPieces, pairWalk, quartersIn, stateAfter, turnsIn, wholeLook, written } from './walks';
import { plural } from './words';

/** A better way through one step, from the cube as it was. */
export interface Better {
  /** The button that leads to it: "Redo the cross". */
  redo: string;
  /** What it takes, and what it took. */
  headline: readonly [now: string, before: string];
  /** One after the other. */
  walks: readonly Walk[];
  /** What to do on the real cube to have it in the hands, one thing after the other, from a cube like this. `blind`: from memory, because it was the plan that was missing. */
  practice: { items: readonly ItemId[]; state: string; slot?: Slot; blind?: boolean };
  /** It took long to find: do the end of the step before it once more, and look for it meanwhile. `was` is how long it took, in milliseconds. */
  ahead?: AheadStart & { was: number };
  /** Set if it's another algorithm than the one they use. It's theirs to choose, and nothing is suggested for this case again once they did. */
  choice?: Choice;
}

/**
 * To use the new one, call `training.prefer(item, alg)`, and to keep theirs, `training.prefer(item, theirs)`. To try it before
 * that, hand `{ [item]: alg }` to `training.practise` as `preferred`.
 */
export interface Choice extends Suggestion { item: ItemId; theirs: string }

/** What there is to say about a turn. `dot`: the side whose edge it drops in for good. */
export interface Mark { mark?: 'wasted' | 'wrong'; dot?: Face }

/** One way through a step, written for whoever holds the cube like that. */
export interface Way {
  /** What it's called. Two looks have only that: what matters is that there were two. */
  name?: string;
  /** Its turns, in the pieces that go in one breath. */
  groups: readonly (readonly string[])[];
  /** One for each turn. */
  marks?: readonly (Mark | undefined)[];
  /** Turns as a person counts them. None for something that broke off. */
  count?: number;
}
/** What they did. For each turn, how many quarter turns of the solve came before it. */
export interface Yours extends Way { at: readonly number[] }
export interface Best extends Way { walk: Walk }

/** Where the cube stands still, and what's marked on it. */
export interface Stand {
  /** Quarter turns of the solve made by then. */
  turns: number;
  hold: Hold;
  /** What's in colour. Null is everything. */
  lit: Highlight | null;
  /** The turn the arrow shows: the better one. */
  next?: Turn;
}

/** One step of a solve: what they did, what's best, and the moment that matters. */
export interface Lesson {
  /** What happened, if `line` doesn't say it. */
  fact?: string;
  /** The one thing to take from it. Left out if there's nothing to learn. */
  line?: string;
  /** `fact` is something that went wrong, which says more than `line` does. */
  mishap?: true;
  yours: Yours | null;
  best: Best | null;
  /** They did it well. */
  fine: boolean;
  stand: Stand;
  /** Milliseconds there were to win. */
  saves: number;
  better: Better | null;
}

/**
 * The one sentence a step is left with. How long a stop was is drawn where the step is, so what to do about it says more;
 * what went wrong says more than how to know the case, which the way back to it teaches.
 */
export const sentenceOf = ({ fact, line, mishap }: Pick<Lesson, 'fact' | 'line' | 'mishap'>): string | undefined => (mishap ? fact ?? line : line ?? fact);

/** Stops shorter than this in one step aren't worth a word. */
const LONG_STOP_MS = 1_000;
const LONG_PAIR_STOP_MS = 1_500;
/** Longer than this at one last-layer case, and it's worth practising. */
const LONG_LOOK_MS = 3_000;
/** The second of two looks can begin before the first is over. */
const LATE_LOOK_MS = 2_000;
const FAIR_LOOK_MS = 1_500;
/** More turns than the way that's taught, before it's worth showing. */
const EXTRA_TURNS = 3;
const EXTRA_PAIR_TURNS = 2;
/** Nobody has eyes for anything else before these. */
const LAST_CROSS_TURNS = 4;

const stops = ({ pauses }: StepReview) => pauses.reduce((sum, { length }) => sum + length, 0);
const madeIn = ({ turns }: Review, { from, to }: Span) => turns.slice(from, to);
const count = (walks: readonly Walk[]) => walks.reduce((sum, walk) => sum + countOf(walk), 0);
const usedText = (turns: number) => `You used ${turns}.`;
/** What an arrow can show: one side, turned on its own. */
const plainTurn = (step?: AlgStep): Turn | undefined => (step?.turns.length === 1 && /^[URFDLB]/.test(step.text) ? step.turns[0] : undefined);

/** What each kind of step keeps in colour. */
const litFor = ({ kind, slot }: StepReview): Highlight | null =>
  (kind === 'cross' ? { pieces: CROSS_PIECES } : kind === 'pair' && slot ? { pieces: pairPieces(pairSlot(slot)) } : null);

/**
 * One lesson for each step. `knows` are the last layer cases they do in one look, or are learning to, and
 * `preferred` the algorithms they'd rather use.
 */
export function lessonsOf(review: Review, knows: readonly ItemId[], preferred: Preferred): Lesson[] {
  const search = searchToShow(review);
  const { takeaway } = review;
  const lessons = review.steps.map((step, i): Lesson => {
    const quiet: Lesson = { yours: null, best: null, fine: false, stand: { turns: step.from, hold: step.hold, lit: litFor(step) }, saves: 0, better: null };
    if (step.mistake) return { ...quiet, ...mistake(review, step, step.mistake, preferred) };
    if (step.done && step.from === step.to) return { ...quiet, line: 'Already done.' };
    const helped = review.helped?.includes(step.kind === 'pair' ? 'f2l' : step.kind as 'cross' | 'oll' | 'pll');
    const found = step.kind === 'cross' ? cross(review, step) : step.kind === 'pair' ? pair(review, step, search?.step === i ? search : null)
      : lastLayer(review, step, knows, preferred);
    // They did what they were told, so there's nothing to judge.
    if (helped && found.yours) return { ...quiet, yours: { ...found.yours, marks: undefined }, ...(step.done && step.kind !== 'cross' && step.kind !== 'pair' && practiceNow(step, preferred)) };
    const lesson = { ...quiet, ...found };
    return takeaway?.step === i && step.done ? { ...lesson, ...asSaid(review, takeaway, lesson, preferred) } : lesson;
  });
  // Once in a solve is enough, and not where something else was said already.
  const passed = passedBy(review, [search?.step, takeaway?.step]);
  if (!passed) return lessons;
  const { yours, ...lesson } = lessons[passed.step];
  return lessons.with(passed.step, { ...lesson, yours: yours && { ...yours, marks: undefined }, ...passed.lesson });
}

/** What was said right after the solve is said here too, in the same words and at the same moment, unless this step shows it anyway. */
function asSaid(review: Review, { topic, text, at, saving }: Takeaway, lesson: Lesson, preferred: Preferred): Partial<Lesson> | null {
  const step = review.steps[review.takeaway!.step];
  const { fact, line } = apart(text);
  /** The pattern it names, which may be cut in another way in the row. */
  const named = /^You stopped (.+ s) \w+ \((.+)\)\.$/.exec(text);
  const isInRow = named && lesson.yours?.groups.some((texts) => typed(texts.join(' ')) === named[2]);
  // One look at a pair is told by the pair, whatever the others took.
  const isSaid = lesson.fact === fact || lesson.line === fact || !!lesson.better?.ahead;
  if (isSaid || SHOWN_ANYWAY.has(topic) && lesson.line) return null;
  const said = { fine: false, saves: Math.max(lesson.saves, saving), better: lesson.better ?? againFor(step, topic, preferred) };
  // What they looked at is what there is to see. Where another algorithm is offered, the sentence is about that, as the row and the button below it are.
  if (topic === 'oll-look' || topic === 'pll-look') return { ...said, fact, line: (topic === 'pll-look' || lesson.better?.choice) && lesson.line || line };
  const turns = Math.max(step.from, review.times.filter((time) => time <= at).length);
  const next = review.moves.find(({ from }) => from >= turns);
  const isStop = STOPS.has(topic) && turns > step.from;
  return {
    ...said, ...(line ? { fact, line } : { fact: undefined, line: named && !isInRow ? `You stopped for ${named[1]} here.` : fact }),
    ...(isStop && {
      stand: { turns, hold: held(review, turns, step.hold), lit: litFor(step), ...(next?.turns.length === 1 && { next: next.turns[0] }) },
      ...(!line && lesson.yours && { yours: onlyAt(lesson.yours, turns) }),
    }),
  };
}
const STOPS: ReadonlySet<Topic> = new Set(['cross-stops', 'inside-pairs', 'oll-stops', 'pll-stops', 'pll-line-up', 'oll-second-look']);
/** Both ways, one below the other, say more than the sentence. */
const SHOWN_ANYWAY: ReadonlySet<Topic> = new Set(['cross-turns', 'long-pair', 'rotations', 'oll-extra', 'pll-extra', 'pll-two-looks', 'mistake']);

/** The pattern with this turn in it is bright, the others are pale. */
function onlyAt({ groups, at, ...yours }: Yours, turns: number): Yours {
  let from = 0;
  const marks = groups.flatMap(({ length }) => {
    const isIt = at[from] <= turns && turns < (at[from + length] ?? Infinity);
    from += length;
    return Array.from({ length }, (): Mark | undefined => (isIt ? undefined : { mark: 'wasted' }));
  });
  return { ...yours, groups, at, marks: marks.every(Boolean) ? undefined : marks };
}

/** The same step once more, where nothing about its turns was wrong. */
function againFor(step: StepReview, topic: Topic, preferred: Preferred): Better | null {
  const { kind, state, slot } = step;
  if (kind === 'cross') {
    const way = crossWay(step);
    return way && { ...way, practice: { ...way.practice, blind: topic === 'cross-stops' } };
  }
  if (kind === 'oll' || kind === 'pll') return lastLayerWay({ state, hold: heldReady(step) }, step.looks.length < 2, preferred)?.better ?? null;
  if (kind !== 'pair' || !slot) return null;
  const hold = upright(step.hold);
  const [way] = waysToSolve(state, pairSlot(slot), hold);
  return { redo: REDO_PAIR, headline: [`${plural(way.count, 'turn')}.`, ''], walks: [pairWalk(way, state, hold)], practice: aPair(state, pairSlot(slot)) };
}

/** A walk through turns that nobody explained. */
const plainWalk = (start: string, hold: Hold, turns: readonly AlgStep[]): Walk => ({ start, hold, before: [], ideas: turns.length ? [{ text: '', turns, lit: {}, about: [] }] : [] });
const inBites = <T extends AlgStep>(steps: readonly T[], bites: readonly Bite[]): string[][] => bites.map(({ from, to }) => steps.slice(from, to).map(({ text }) => text));

/** A walk as a row to read. */
const bestOf = (step: 'cross' | 'f2l' | 'oll' | 'pll', walk: Walk): Best => ({ groups: inBites(turnsIn(walk), bitesFor(step, walk)), count: countOf(walk), walk });
/** Several after each other as one. */
const joined = ([first, ...others]: readonly Walk[]): Walk => ({ ...first, before: [], ideas: [first, ...others].flatMap(({ before, ideas }) => [...plainWalk('', first.hold, before).ideas, ...ideas]) });

/** One of their turns, and how many quarter turns of the solve came before it. */
interface Made extends AlgStep { at: number }

/**
 * Their turns as they'd write them, or as they'd be written from how the cube was held first, if that's only a guess.
 * In a guess too, two opposite sides at once are the slice they nearly always are, and the turns after it are named
 * from where that leaves the cube: M2 U, not R2 L2 D.
 */
function madeAs({ moves }: Review, { from, to }: Span, hold: Hold): Made[] {
  let guessed = hold;
  return moves.filter((move) => move.from >= from && move.to <= to).flatMap((move, i): Made[] => {
    if (move.text === null) {
      if (move.turns.length > 1) {
        const { text, after } = likeliest(move.turns, guessed);
        guessed = after;
        return [{ text, turns: [...move.turns], hold: after, at: move.from }];
      }
      let at = move.from;
      return written(guessed, formatTurns(move.turns)).map((step) => {
        const one = { ...step, at };
        at += quartersIn(step.turns);
        return one;
      });
    }
    // The first one is how it's held for this step anyway.
    const turned = move.rotation && i ? readAlg(move.rotation.text, moves[moves.indexOf(move) - 1].after) : [];
    return [...turned.map((step) => ({ ...step, at: move.from })), { text: move.text, turns: [...move.turns], hold: move.after, at: move.from }];
  });
}

/** How far they went the best way: how many of their turns that were, which of its turns came next, and how it's held for that one. */
function sharedWith(walk: Walk, made: readonly Made[], { states }: Review): { turns: number; next?: AlgStep; hold: Hold } {
  const steps = turnsIn(walk).filter(({ turns }) => turns.length);
  let [state, place] = [walk.start, 0];
  const off = made.findIndex(({ turns, at }) => {
    if (!turns.length) return false;
    const next = steps[place] && stateAfter(state, [steps[place]]);
    if (next !== states[at + quartersIn(turns)]) return true;
    [state, place] = [next, place + 1];
    return false;
  });
  const all = turnsIn(walk);
  return { turns: off < 0 ? made.length : off, next: steps[place], hold: all[all.indexOf(steps[place]) - 1]?.hold ?? walk.hold };
}

/** What they did, pale from where it left the best way. */
const besideBest = (made: readonly Made[], bites: readonly Bite[], shared: number): Yours =>
  ({ groups: inBites(made, bites), at: made.map(({ at }) => at), marks: made.map((_, i) => (i < shared ? undefined : { mark: 'wasted' })), count: made.filter(({ turns }) => turns.length).length });

function cross(review: Review, step: StepReview): Partial<Lesson> {
  const { state, hold } = step;
  const { used, best, verdict, turns, takeaway } = reviewCross(state, madeIn(review, step), hold);
  const own = turns.flatMap(({ turn }) => written(hold, formatTurns([turn])));
  const isLonger = verdict === 'longer' && step.done;
  const yours: Yours = {
    groups: own.map(({ text }) => [text]), at: turns.map(({ from }) => step.from + from), count: used,
    marks: turns.map(({ places, wasted }) => ({ ...(isLonger && wasted > 0 && { mark: 'wasted' as const }), ...(places && { dot: places }) })),
  };
  if (!step.done) return { ...unfinished(step, crossWay(step)), yours: null };
  const each = (step.end - step.start) / Math.max(1, used);
  const stopped = stops(step);
  if (!isLonger) {
    if (stopped < LONG_STOP_MS) return { yours, fine: true };
    // The turns were right. It was the plan that was missing, so they do it again from memory.
    const way = crossWay(step)!;
    return { fact: `You stopped for ${seconds(stopped)}.`, line: 'Plan all four edges before your first turn.', yours, saves: stopped, better: { ...way, practice: { ...way.practice, blind: true } } };
  }
  const walk = joined([crossStory({ start: state, turns: formatTurns(madeIn(review, step)), times: review.times.slice(step.from, step.to) }, hold).better!]);
  const { turns: placing } = reviewCross(state, turnsIn(walk).flatMap((one) => one.turns), hold);
  const way: Best = { ...bestOf('cross', walk), marks: placing.map(({ places }) => (places ? { dot: places } : undefined)) };
  const about = takeaway?.edges.map((edge) => `U${edge}`) ?? [];
  return {
    ...(takeaway && { line: takeaway.text }), yours, best: way, saves: (used - best) * each,
    stand: {
      turns: step.from + (takeaway?.better.from ?? 0), hold, next: takeaway?.better.route.turns[0],
      lit: about.length ? { pieces: [...CROSS_PIECES.slice(0, 5), ...about], quiet: CROSS_PIECES } : { pieces: CROSS_PIECES },
    },
    better: { ...crossWay(step)!, headline: [`${plural(best, 'turn')}.`, usedText(used)], walks: [walk] },
  };
}

function crossWay({ state, hold }: StepReview): Better | null {
  const plan = crossPlan(state, hold);
  if (!plan) return null;
  const best = countOf(plan.walk);
  return { redo: 'Redo the cross', headline: [`${plural(best, 'turn')}.`, ''], walks: [plan.walk], practice: { items: [`cross:${best}`], state } };
}

/** What to do from where a solve was given up. */
function unfinished(step: StepReview, better: Better | null, line?: string): Partial<Lesson> {
  const walk = better && joined(better.walks);
  const kind = step.kind === 'pair' ? 'f2l' : step.kind as 'cross' | 'oll' | 'pll';
  const first = walk?.ideas.find(({ text, turns }) => text && turns.length);
  const isLast = kind === 'oll' || kind === 'pll';
  return {
    fact: 'You stopped here.', line: line ?? walk?.recap ?? first?.text, best: walk && bestOf(kind, walk), better,
    ...(walk && { stand: { turns: step.from, hold: walk.hold, lit: isLast ? seen(walk) : first?.lit ?? litFor(step), ...(!isLast && { next: plainTurn(turnsIn(walk).find(({ turns }) => turns.length)) }) } }),
    saves: step.end - step.start,
  };
}

const aPair = (state: string, slot: Slot): Better['practice'] => ({ items: [itemOf('f2l', pairCaseOf(state, slot)!)], state, slot });

function pair(review: Review, step: StepReview, search: Search | null): Partial<Lesson> {
  const { state, from, to, start } = step;
  const hold = upright(step.hold);
  if (!step.done) {
    const choice = crossDone(state) ? chooseNext(state, hold) : null;
    const better = choice && { redo: REDO_PAIR, headline: [`${plural(choice.way.count, 'turn')}.`, ''] as const, walks: [pairWalk(choice.way, state, hold)], practice: aPair(state, choice.slot) };
    return unfinished({ ...step, slot: null }, better);
  }
  const holds = review.moves.filter((move) => move.from >= from && move.to <= to)
    .flatMap((move) => (move.rotation?.stays ? [{ at: move.rotation.at, hold: move.before }] : []));
  const found = reviewPair({
    start: state, turns: formatTurns(madeIn(review, step)), times: review.times.slice(from, to), from: start, hold,
    ...(review.holds.tilt && { holds }),
  });
  const made = madeAs(review, step, hold);
  const bites = bitesFor('f2l', plainWalk(state, hold, made));
  const plain: Yours = { groups: inBites(made, bites), at: made.map(({ at }) => at), count: made.filter(({ turns }) => turns.length).length };
  if (!found) return { yours: plain, fine: true };

  const { slot, turns, pace } = found;
  // Every one of them takes long to find. Only the longest is worth a word.
  const cost = found.costs.find(({ kind, ms }) => kind !== 'search' && ms > LONG_PAIR_STOP_MS);
  const [shortest] = waysToSolve(state, slot, hold);
  const isShorter = found.better?.rotation === null && shortest.rotation !== null || turns - (found.better ?? shortest).count >= EXTRA_PAIR_TURNS;
  const way = isShorter || cost?.kind === 'rotation' ? found.better ?? shortest : null;
  const walk = way && pairWalk(way, state, hold);
  const shared = walk && sharedWith(walk, made, review);
  const lit = { pieces: pairPieces(slot) };
  const redo: Better = {
    redo: REDO_PAIR, headline: [`${plural((way ?? shortest).count, 'turn')}.`, way ? usedText(turns) : ''], walks: [walk ?? pairWalk(shortest, state, hold)], practice: aPair(state, slot),
  };
  const rows = { yours: shared ? besideBest(made, bites, shared.turns) : plain, best: walk && bestOf('f2l', walk) };
  if (search) return { ...rows, ...soonerFor(review, search, slot, redo) };

  const saves = (cost?.ms ?? 0) + (way && cost?.kind !== 'turns' ? (turns - way.count) * pace : 0);
  if (cost && cost.kind !== 'turns' && cost.kind !== 'rotation') {
    // Where it happened, and what there was to see there.
    const at = from + (cost.kind === 'slow' ? 0 : cost.from);
    const [fact, line] = found.told[found.costs.indexOf(cost)];
    return { ...rows, fact: cost.kind === 'pause' ? `You stopped for ${seconds(cost.ms)} here.` : fact, line, saves, stand: { turns: at, hold: held(review, at, hold), lit }, better: redo };
  }
  if (!walk || !shared) return { ...rows, fine: true };
  return {
    ...rows, line: cost?.kind === 'rotation' ? found.told[found.costs.indexOf(cost)][0] : walk.recap ?? tipAt(walk, shared.next), saves, better: redo,
    stand: { turns: made[shared.turns]?.at ?? from, hold: shared.hold, lit, next: plainTurn(shared.next) },
  };
}
const REDO_PAIR = 'Redo this pair';
/** What the best way says about one of its turns. */
const tipAt = ({ ideas }: Walk, step?: AlgStep): string | undefined => (step && ideas.find(({ turns }) => turns.includes(step)))?.text || ideas.find(({ text }) => text)?.text;
/** How the cube was held for the turn after this many. */
const held = ({ moves }: Review, turns: number, usual: Hold): Hold => { const move = moves.find(({ from }) => from >= turns); return move ? upright(move.before) : usual; };

/** Theirs has to have taken this many more turns, or this long to find, before another pair is worth pointing out. */
const EASIER_BY_TURNS = 4;
const LOOKED_FOR_MS = 1_500;

/** The pair that lay ready in plain view while they did a harder one: only where that cost the most. */
function passedBy(review: Review, taken: readonly (number | undefined)[]): { step: number; lesson: Partial<Lesson> } | null {
  const { steps, holds, helped } = review;
  if (!holds.sure || helped?.includes('f2l')) return null;
  const found = steps.flatMap((step, i) => {
    const { kind, done, slot, pairs, state, thinking } = step;
    if (kind !== 'pair' || !done || !slot || pairs !== 1 || taken.includes(i)) return [];
    const hold = upright(step.hold);
    const [first, ...others] = rankPairs(state, hold);
    const own = others.find((one) => one.slot === pairSlot(slot));
    const ready = readPairs(state)?.find((one) => one.slot === first?.slot)?.status;
    if (!own || own.good || ready !== 'together' && ready !== 'ready' || first.way.rotation) return [];
    if (plainToSee([state], [hold], SLOTS.find((one) => pairSlot(one) === first.slot)!) !== 'pieces') return [];
    const more = step.turns - first.way.count;
    if (more < EASIER_BY_TURNS && thinking <= LOOKED_FOR_MS) return [];
    const walk = pairWalk(first.way, state, hold);
    const Name = first.name[0].toUpperCase() + first.name.slice(1);
    const lesson: Partial<Lesson> = {
      fact: undefined, line: ready === 'together' ? `${Name} was already together.` : `${Name} was ready to go in.`,
      best: bestOf('f2l', walk), fine: false, saves: Math.max(0, more) * (step.turning / Math.max(1, step.turns)) + Math.max(0, thinking - FAIR_LOOK_MS) / 2,
      stand: { turns: step.from, hold, lit: { pieces: pairPieces(first.slot) }, next: plainTurn(turnsIn(walk).find(({ turns }) => turns.length)) },
      better: { redo: `Try ${first.name} first`, headline: [`${plural(first.way.count, 'turn')}.`, usedText(step.turns)], walks: [walk], practice: aPair(state, first.slot) },
    };
    return [{ step: i, lesson }];
  });
  return found.reduce<(typeof found)[number] | null>((most, one) => (!most || one.lesson.saves! > most.lesson.saves! ? one : most), null);
}

/** The pair that took the longest to find: what could be seen of it while the one before it went in. */
function soonerFor({ steps, turns, states }: Review, { before, length, told }: Search, slot: Slot, redo: Better): Pick<Lesson, 'fact' | 'line' | 'stand' | 'saves' | 'better'> {
  const step = steps[before];
  const from = step.kind === 'cross' ? Math.max(step.from, step.to - LAST_CROSS_TURNS) : lastOpening(states, step);
  return {
    ...told, saves: length - FAIR_LOOK_MS,
    // The others matter here too.
    stand: { turns: from, hold: upright(step.hold), lit: { pieces: pairPieces(slot), others: 'ghost' } },
    better: { ...redo, ahead: { state: states[from], slot, first: turns.slice(from, step.to), was: length } },
  };
}

/** Where the side was opened that closed last. */
function lastOpening(states: readonly string[], { from, to }: Span): number {
  let [at, isOpen] = [to, false];
  // Top turns after it aren't part of it.
  for (; at > from; at--) {
    const isWhole = crossDone(states[at]);
    if (isOpen && isWhole) return at;
    isOpen ||= !isWhole;
  }
  return from;
}

/** Held so that what there is to see is where the words say. */
function heldReady({ state, hold }: Pick<StepReview, 'state' | 'hold'>): Hold {
  const reading = recognise(state, hold);
  return 'front' in reading ? { up: 'D', front: reading.front } : hold;
}
/** What there is to know a case by, before its turns. */
const seen = ({ ideas }: Walk): Highlight | null => ideas.find(({ turns, about }) => !turns.length && about.length)?.lit ?? null;
/** An OLL without a name is known by what it looks like. */
const isNamed = ({ id, name, step }: Case) => step === 'pll' || name !== id;
/** What fits beside the count on a small phone, in letters. */
const LONGEST_NAME = 28;
function looksText(names: readonly (string | null)[]): string {
  const text = names.map((name, i) => name ?? `${i ? 'your' : 'Your'} own way`).join(', then ');
  return text.length > LONGEST_NAME ? 'Your own way' : text;
}
const knownBy = (it: Case) => (isNamed(it) ? `${it.name}. ${it.look}` : it.look);

function lastLayer(review: Review, step: StepReview, knows: readonly ItemId[], preferred: Preferred): Partial<Lesson> {
  const kind = step.kind as 'oll' | 'pll';
  const ready = { ...step, hold: heldReady(step) };
  const inOne = lastLayerWay(ready, true, preferred);
  if (!inOne) return { line: 'Only the top was left to turn.' };
  const reading = caseOf(inOne.case);
  if (!step.done) return unfinished(step, inOne.better, knownBy(reading));
  const made = madeIn(review, step);
  const { looks } = reviewLastLayer({ start: step.state, turns: made, times: review.times.slice(step.from, step.to), since: step.start })![kind]!;
  const turns = handTurns(made);
  const [miss] = step.misses;
  const isOne = looks.length === 1 && !miss;
  // PLL in one look comes first, and until that's known, OLL in two is the right way.
  const whole = kind === 'pll' || knows.includes(itemOf(kind, reading.id)) || PLL.every(({ id }) => knows.includes(itemOf('pll', id)));
  const yours = isOne ? ownLook(review, step, looks[0], reading, turns)
    : { name: looksText(looks.map(({ id }) => id && nameOf(id))), groups: [], at: [], count: turns };

  const way = whole ? inOne.better : lastLayerWay(ready, false, preferred)!.better;
  const walk = joined(way.walks);
  const best = countOf(walk);
  const stand: Stand = { turns: step.from, hold: ready.hold, lit: seen(inOne.better.walks[0]) };
  const shown = { yours, stand, line: knownBy(reading) };
  const each = step.turning / Math.max(1, step.turns);
  const better: Better = { ...way, headline: [way.headline[0], usedText(turns)] };

  if (miss) {
    const cost = miss.end - miss.start;
    const tried = matchAlg(madeIn(review, miss))?.case;
    const fact = tried && isNamed(tried) && isNamed(reading) ? `You did ${aCase(tried)} on ${aCase(reading)}.` : `One algorithm didn’t help. It cost ${seconds(cost)}.`;
    return { ...shown, fact, mishap: true, best: bestOf(kind, walk), saves: cost, better };
  }
  const easier = whole && !isOne ? null : easierWay(review, step, looks.at(-1)!, preferred);
  if (easier) return { ...shown, ...easier };
  // They chose another one, and are still on their way to it.
  const chosen = preferred[itemOf(kind, reading.id)];
  if (isOne && chosen !== undefined && nameOfWay(chosen) !== nameWay(made)) return { ...shown, best: bestOf(kind, walk), saves: 0, better };
  // An algorithm that's on the list is as good as another, unless it took more than it needs.
  const enough = (isOne && looks[0].alg?.moves) || best;
  if ((whole && !isOne) || turns > enough + EXTRA_TURNS) {
    // They knew the right one, and did it from a side where it doesn't do it all.
    const isTurned = whole && !isOne && looks[0].id === reading.id;
    // What came after the first look, or was turned too much.
    const saves = isOne ? (turns - best) * each : looks.slice(1).reduce((sum, { looking, turning }) => sum + (looking ?? 0) + (turning ?? 0), 0);
    return { ...shown, ...(isTurned && { fact: `One ${called(reading)} was enough, held right.`, mishap: true as const }), best: bestOf(kind, walk), saves, better };
  }
  if (isOne) {
    if (step.thinking > LONG_LOOK_MS) return { ...shown, fact: `You looked for ${seconds(step.thinking)}.`, saves: step.thinking - FAIR_LOOK_MS, better };
  } else {
    // Two looks that are right for now: the longer wait of the two, and when that one could have been seen.
    const waits = looks.slice(0, 2).map(({ looking }) => looking ?? 0);
    const longest = waits.indexOf(Math.max(...waits));
    if (waits[longest] > LATE_LOOK_MS) {
      const late = looks[longest];
      return { yours, ...ollLookWords(longest, waits[longest]), saves: waits[longest] - FAIR_LOOK_MS, better: waits[longest] > LONG_LOOK_MS ? better : null, stand: { ...stand, turns: step.from + late.from, hold: step.hold } };
    }
  }
  return { yours, fine: true, stand: { ...stand, hold: step.hold } };
}

/** Said aloud, these begin with a vowel: an F perm, an Na perm. */
const AN = /^[AEFHNR]/;
const aCase = ({ name, step }: Case) => (step === 'pll' ? `${AN.test(name) ? 'an' : 'a'} ${name} perm` : name);

/** One look, written in the pieces of the algorithm it was. */
function ownLook(review: Review, step: StepReview, { alg }: LookTaken, it: Case, count: number): Yours {
  const made = madeAs(review, step, step.hold);
  const known = alg && wholeLook(step.state, step.hold, { [itemOf(it.step, it.id)]: alg.text })?.walk;
  const listed = known && alongside(turnsIn(known), madeIn(review, step), step.from);
  // Where it isn't clear how they held it, it's written the way it's listed.
  const steps = listed && (!review.holds.sure || listed.length !== made.length) ? listed : made;
  const bites = known && listed ? fitted(bitesFor(it.step, known), steps.length) : bitesOf(plainWalk(step.state, step.hold, steps));
  return { ...(isNamed(it) && { name: it.name }), groups: inBites(steps, bites), at: steps.map(({ at }) => at), count };
}
/** A top turn at the end goes with the last piece. */
const fitted = (bites: readonly Bite[], length: number): Bite[] => bites.map((bite, i) => (i === bites.length - 1 ? { ...bite, to: length } : bite));

/** Finds the turns of an algorithm among those that were made. Null if they aren't the same one after the other, but for the top at the end. */
function alongside(steps: readonly AlgStep[], made: readonly Turn[], from: number): Made[] | null {
  let at = 0;
  const found = steps.map((step): Made => {
    const one = { ...step, at: from + at };
    at += quartersIn(step.turns);
    return one;
  });
  const isSame = steps.every(({ turns }, i) => {
    const own = made.slice(found[i].at - from, found[i].at - from + quartersIn(turns));
    return turns.every(({ face, quarters }) => own.filter((turn) => turn.face === face).reduce((sum, turn) => sum + turn.quarters, 0) % 4 === quarters);
  });
  const rest = made.slice(at);
  if (!isSame || rest.some(({ face }) => face !== 'D')) return null;
  const top = rest.reduce((sum, { quarters }) => sum + quarters, 0) % 4;
  return top ? [...found, ...written(steps.at(-1)!.hold, formatTurns([{ face: 'D', quarters: top as Turn['quarters'] }])).map((step) => ({ ...step, at: from + at }))] : found;
}

/** How many times as many turns as it takes can still be one algorithm. */
const ONE_WAY = 1.5;

/** Another algorithm for the case of one look, if it's clearly easier than theirs and they haven't chosen one yet. */
function easierWay(review: Review, step: StepReview, { from, to, turning }: LookTaken, preferred: Preferred): Pick<Lesson, 'line' | 'best' | 'stand' | 'saves' | 'better'> | null {
  const { states, turns } = review;
  const state = states[step.from + from];
  const hold = heldReady({ state, hold: step.hold });
  const reading = recognise(state, hold);
  if (!('case' in reading)) return null;
  const { case: it } = reading;
  const item = itemOf(it.step, it.id);
  const made = turns.slice(step.from + from, step.from + to);
  if (preferred[item] !== undefined || handTurns(made) > ONE_WAY * it.algs[0].moves + 1) return null;
  const theirs = nameWay(made);
  const tip = suggestion(it, theirs, turning ?? 0);
  const way = tip && wholeLook(state, hold, { ...preferred, [item]: tip.alg });
  if (!tip || !way) return null;
  // Without the top turns around them: those are another matter each time.
  const [now, before] = [tip.alg, theirs].map((text) => readChunks(text).moves);
  // How much shorter it is stands beside it.
  const why = tip.why.split(', ').filter((reason) => !/ shorter$/.test(reason)).join(', ');
  const best = bestOf(it.step, way.walk);
  return {
    line: `Try this ${called(it)}${why && `: ${why[0].toLowerCase()}${why.slice(1)}`}.`,
    best: { ...best, count: best.count! < handTurns(made) ? best.count : undefined }, stand: { turns: step.from + from, hold, lit: seen(way.walk) },
    saves: Math.max(0, ((turning ?? 0) * (before - now)) / before),
    better: {
      redo: 'Try this one', headline: now < before ? [`${plural(now, 'turn')}.`, `Yours has ${before}.`] : [`${tip.why}.`, ''], walks: [way.walk],
      practice: { items: [item], state }, choice: { ...tip, item, theirs },
    },
  };
}

const called = (it: Case) => (it.step === 'pll' ? `${it.name} perm` : isNamed(it) ? it.name : 'algorithm');

/** In one look, or in two. Null if there's nothing left but to turn the top. */
function lastLayerWay({ state, hold }: Pick<StepReview, 'state' | 'hold'>, whole: boolean, preferred: Preferred): { case: Case['id']; better: Better } | null {
  const reading = recognise(state, hold);
  const one = wholeLook(state, hold, preferred);
  if (!one || !('case' in reading)) return null;
  const looks = whole ? [one] : lookByLook(state, hold, preferred);
  const walks = looks.map(({ walk }) => walk);
  return {
    case: reading.case.id,
    better: { redo: `Redo this ${reading.case.step.toUpperCase()}`, headline: [`${plural(count(walks), 'turn')}.`, ''], walks, practice: { items: looks.map(({ item }) => item), state } },
  };
}

/** For a case where the app showed the turns: there's nothing to judge, only something to learn. */
function practiceNow(step: StepReview, preferred: Preferred): Partial<Lesson> {
  const ready = { ...step, hold: heldReady(step) };
  const way = lastLayerWay(ready, true, preferred);
  if (!way) return {};
  const [walk] = way.better.walks;
  return { line: helpWords(way.case), best: null, stand: { turns: step.from, hold: ready.hold, lit: seen(walk) }, saves: step.end - step.start, better: way.better };
}

/** Where something went wrong: what they turned there, and what belonged there. */
function mistake(review: Review, step: StepReview, wrong: Mistake, preferred: Preferred): Partial<Lesson> {
  const { slip, alg, during, redone: { pairs } } = wrong;
  const cost = step.end - step.start;
  const told = { line: mistakeWords({ ...step, mistake: wrong }), saves: 0 };
  if (during === 'pair' || !alg) return { ...told, stand: { turns: slip, hold: held(review, slip, step.hold), lit: pairs.length ? { pieces: [...new Set(pairs.flatMap((slot) => pairPieces(pairSlot(slot))))] } : null } };

  const it = caseOf(lookCase(alg.id));
  const item = itemOf(it.step, it.id);
  const begun = review.states.findLastIndex((state, i) => i <= slip && f2lSolved(state) && isCase(state, it));
  if (begun < 0) return { ...told, stand: { turns: slip, hold: held(review, slip, step.hold), lit: null } };
  const state = review.states[begun];
  const usual = lastLayerWay({ state, hold: heldReady({ state, hold: held(review, begun, step.hold) }) }, true, preferred)!.better;
  const better: Better = { ...usual, redo: `Redo ${trackName(alg.id)}`, practice: { items: [item], state } };
  const track = alg.turned && alg.should ? trackAt(review, it, begun, slip, preferred) : null;
  if (!track) return { ...told, saves: cost, better, stand: { turns: slip, hold: held(review, slip, step.hold), lit: null } };
  const { walk, done } = track;
  const steps = turnsIn(walk);
  const bites = bitesFor(it.step, walk).flatMap(({ from, to }) => (from <= done ? [{ from, to: Math.min(to, done + 1) }] : []));
  let at = begun;
  const places = steps.slice(0, done + 1).map(({ turns }) => { const now = at; at += quartersIn(turns); return now; });
  const own = [...steps.slice(0, done), { ...steps[done], text: alg.turned! }];
  return {
    ...told, saves: cost, better,
    yours: { groups: inBites(own, bites), at: places, marks: own.map((_, i) => (i === done ? { mark: 'wrong' } : undefined)) },
    best: { groups: inBites(steps, bites), walk: { ...walk, ideas: [...plainWalk(state, walk.hold, steps.slice(0, done + 1)).ideas] } },
    stand: { turns: slip, hold: steps[done - 1]?.hold ?? walk.hold, lit: null, next: plainTurn(steps[done]) },
  };
}
const isCase = (state: string, { id }: Case) => { const reading = recognise(state); return 'case' in reading && reading.case.id === id; };

/** The algorithm they were doing, from the side they did it, and how many of its turns went right. */
function trackAt({ states }: Review, it: Case, begun: number, slip: number, preferred: Preferred): { walk: Walk; done: number } | null {
  const item = itemOf(it.step, it.id);
  for (const alg of [preferred[item], ...it.algs.map(({ text }) => text)]) {
    for (const front of ['F', 'R', 'B', 'L'] as const) {
      const walk = wholeLook(states[begun], { up: 'D', front }, alg ? { [item]: alg } : {})?.walk;
      if (!walk) continue;
      let [state, at] = [states[begun], begun];
      const done = turnsIn(walk).findIndex((step) => {
        if (at >= slip) return true;
        state = stateAfter(state, [step]);
        at += quartersIn(step.turns);
        return state !== states[at];
      });
      if (done > 0 && at === slip) return { walk, done };
    }
  }
  return null;
}
