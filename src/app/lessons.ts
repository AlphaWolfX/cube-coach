import { reviewCross } from '../cross';
import { formatTurns } from '../cube/state';
import { type Slot, caseOf as pairCaseOf, chooseNext, crossDone, pairName, reviewPair, upright, waysToSolve } from '../f2l';
import { type Case, type StepReview as LastLayerStep, type LookTaken, PLL, type Suggestion, caseOf, handTurns, nameOf, nameOfWay, nameWay, readChunks, recognise, reviewLastLayer, suggestion, tidy } from '../lastlayer';
import { type Review, type StepReview, pairSlot } from '../review';
import type { ItemId } from '../training';
import { type Preferred, itemOf } from './coaches';
import { CROSS_PIECES, LAST_LAYER, type Walk, countOf, crossPlan, lookByLook, pairIdea, pairPieces, pairWalk, wholeLook, written } from './walks';
import { plural } from './words';

/** A better way through one step, from the cube as it was. */
export interface Better {
  /** What it takes, and what it took. */
  headline: readonly [now: string, before: string];
  /** One after the other. */
  walks: readonly Walk[];
  /** What they did from the same cube, to compare. */
  own?: Own;
  /** What to do on the real cube to have it in the hands, one thing after the other, from a cube like this. */
  practice: { items: readonly ItemId[]; state: string; slot?: Slot };
  /** Set if it's another algorithm than the one they use. It's theirs to choose, and nothing is suggested for this case again once they did. */
  choice?: Choice;
}

export interface Own { walk: Walk; /** How many turns it took, and how many are enough. */ used: number; best: number }

/**
 * To use the new one, call `training.prefer(item, alg)`, and to keep theirs, `training.prefer(item, theirs)`. To try it before
 * that, hand `{ [item]: alg }` to `training.practise` as `preferred`.
 */
export interface Choice extends Suggestion { item: ItemId; theirs: string }

/** What a teacher would say about one step of a solve. */
export interface Lesson {
  /** What happened. */
  text: string;
  /** What to try there, and what it's for. Left out if there's nothing better, or `text` says it. */
  instead?: string;
  better: Better | null;
}

/** Stops shorter than this in one step aren't worth a word. */
const LONG_STOP_MS = 1_000;
const LONG_LOOK_MS = 2_000;
/** What there is to see before each look of a 2-look OLL, while the turns before it are still going on. */
const SEE_SOONER = ['watch yellow as the last pair goes in', 'watch them while finishing the edges'];
const LOOKS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];
/** More turns than the way that's taught, before it's worth showing. */
const EXTRA_TURNS = 3;
/** Nobody has eyes for anything else before these. */
const LAST_CROSS_TURNS = 4;

const seconds = (ms: number) => `${(ms / 1_000).toFixed(1)} s`;
const used = (turns: number) => `You used ${turns}.`;
const enough = (turns: number, best: number) => `${plural(turns, 'turn')}; ${best} ${best === 1 ? 'was' : 'were'} enough.`;
const stops = ({ pauses }: StepReview) => pauses.reduce((sum, { length }) => sum + length, 0);
const turnsIn = ({ turns }: Review, { from, to }: StepReview) => turns.slice(from, to);
const own = (review: Review, step: StepReview, lit: Walk['ideas'][number]['lit'], took: number, best: number): Own => ({
  used: took, best,
  walk: { start: step.state, hold: step.hold, before: [], ideas: [{ text: '', turns: written(step.hold, formatTurns(tidy(turnsIn(review, step)))), lit, about: [] }] },
});
const count = (walks: readonly Walk[]) => walks.reduce((sum, walk) => sum + countOf(walk), 0);

/**
 * One lesson for each step. `knows` are the last layer cases they do in one look, or are learning to, and
 * `preferred` the algorithms they'd rather use.
 */
export const lessonsOf = (review: Review, knows: readonly ItemId[], preferred: Preferred): Lesson[] => review.steps.map((step, i) => {
  if (!step.done) {
    const better = step.kind === 'cross' ? crossWay(step) : step.kind === 'pair' ? nextPair(step) : lastLayerWay(step, true, preferred);
    return { text: `You stopped here after ${seconds(step.end - step.start)}.`, better };
  }
  if (step.from === step.to) return { text: 'This was already done.', better: null };
  if (step.kind === 'cross') return cross(review, step);
  return step.kind === 'pair' ? pair(review, i) : lastLayer(review, step, knows, preferred);
});

function cross(review: Review, step: StepReview): Lesson {
  const { used: turns, best, verdict } = reviewCross(step.state, turnsIn(review, step), step.hold);
  if (verdict === 'longer') {
    const better = { ...crossWay(step, turns)!, own: own(review, step, { pieces: CROSS_PIECES }, turns, best) };
    return { text: enough(turns, best), instead: better.walks[0].ideas[0].text, better };
  }
  const stopped = stops(step);
  return {
    text: stopped > LONG_STOP_MS ? `You stopped for ${seconds(stopped)}: plan all four edges before your first turn.`
      : turns === best ? `${plural(turns, 'turn')}. It can’t be done in fewer.` : `${plural(turns, 'turn')}. The shortest takes ${best}.`,
    better: null,
  };
}

function crossWay({ state, hold }: StepReview, turns?: number): Better | null {
  const plan = crossPlan(state, hold);
  if (!plan) return null;
  const best = countOf(plan.walk);
  return { headline: [`${plural(best, 'turn')}.`, turns === undefined ? '' : used(turns)], walks: [plan.walk], practice: { items: [`cross:${best}`], state } };
}

const aPair = (state: string, slot: Slot): Better['practice'] => ({ items: [itemOf('f2l', pairCaseOf(state, slot)!)], state, slot });

function pair(review: Review, index: number): Lesson {
  const step = review.steps[index];
  const { state, from, to, start } = step;
  const hold = upright(step.hold);
  const holds = review.moves.filter((move) => move.from >= from && move.to <= to)
    .flatMap((move) => (move.rotation ? [{ at: move.rotation.at, hold: move.before }] : []));
  const found = reviewPair({
    start: state, turns: formatTurns(turnsIn(review, step)), times: review.times.slice(from, to), from: start, hold,
    ...(review.holds.tilt && { holds }),
  });
  if (!found) return { text: `${plural(step.turns, 'turn')}.`, better: null };
  const { turns, costs: [cost], say, slot, instead } = found;
  if (!cost && !instead) return { text: `${plural(turns, 'turn')}, hardly a stop.`, better: null };
  const [best] = waysToSolve(state, slot, hold);
  const way = found.better ?? (best.count < turns ? best : null);
  const better = cost?.kind === 'search' ? seenSooner(review, index) : null;
  return {
    text: instead && (!cost || cost.kind === 'turns') ? enough(turns, way!.count) : say,
    ...(instead && { instead }),
    better: better ?? (way && { headline: [`${plural(way.count, 'turn')}.`, used(turns)], walks: [pairWalk(way, state, hold)], practice: aPair(state, slot),
      own: own(review, step, { pieces: pairPieces(slot) }, turns, way.count) }),
  };
}

/** The end of the step before it once more, with this pair's pieces in colour: by then it can be seen where they end up. */
function seenSooner({ steps, turns, states }: Review, index: number): Better | null {
  const step = steps[index];
  const before = steps.findLast(({ to, from }, i) => i < index && to === step.from && to > from);
  if (!before) return null;
  const slot = pairSlot(step.slot!);
  const hold = upright(before.hold);
  const isCross = before.kind === 'cross';
  const from = isCross ? Math.max(before.from, before.to - LAST_CROSS_TURNS) : before.from;
  const text = `Watch the ${pairName(slot)} pair while the ${isCross ? 'cross is finished' : 'last one goes in'}.`;
  const watched = {
    ...pairIdea(slot, text, written(hold, formatTurns(tidy(turns.slice(from, before.to))))),
    // The others matter here too.
    lit: { pieces: pairPieces(slot), others: 'ghost' } as const,
  };
  return {
    headline: ['See it sooner.', ''],
    walks: [{ start: states[from], hold, before: [], ideas: [watched] }, pairWalk(waysToSolve(step.state, slot, hold)[0], step.state, hold)],
    practice: aPair(step.state, slot),
  };
}

/** The pair to do from where a solve was given up. */
function nextPair({ state, hold: held }: StepReview): Better | null {
  const hold = upright(held);
  const choice = crossDone(state) ? chooseNext(state, hold) : null;
  return choice && { headline: [`${plural(choice.way.count, 'turn')}.`, ''], walks: [pairWalk(choice.way, state, hold)], practice: aPair(state, choice.slot) };
}

function lastLayer(review: Review, step: StepReview, knows: readonly ItemId[], preferred: Preferred): Lesson {
  const kind = step.kind as 'oll' | 'pll';
  const made = turnsIn(review, step);
  const look = reviewLastLayer({ start: step.state, turns: made, times: review.times.slice(step.from, step.to), since: step.start })?.[kind];
  if (!look) return { text: 'Only the top was left to turn.', better: null };
  const inOne = lastLayerWay(step, true, preferred)!;
  const best = count(inOne.walks);
  const turns = handTurns(made);
  const { name, look: see } = caseOf(look.case);
  const [miss] = step.misses;
  const wasOne = look.looks.length === 1 && !miss;
  const isLong = turns > best + EXTRA_TURNS;
  const looks = `${LOOKS[look.looks.length] ?? 'Many'} looks`;
  // PLL in one look comes first, and until that's known, OLL in two is the right way.
  const whole = kind === 'pll' || knows.includes(itemOf(kind, look.case)) || PLL.every(({ id }) => knows.includes(itemOf('pll', id)));
  const easier = miss || (whole && !wasOne) ? null : easierWay(review, step, look.looks.at(-1)!, preferred);

  const text = miss ? `One algorithm didn’t help, and cost ${seconds(miss.end - miss.start)}.`
    : !wasOne ? `${looks}: ${look.looks.map(({ id }) => (id ? nameOf(id) : 'your own way')).join(', then ')}.`
      : isLong && !easier ? `${plural(turns, 'turn')}; ${best} are enough.`
        : step.thinking > LONG_LOOK_MS && !easier ? `You looked for ${seconds(step.thinking)}. ${kind === 'pll' ? `${name}: ${lower(see)}` : see}`
          : `One look, ${plural(turns, 'turn')}.`;
  if (easier) return { text, ...easier };
  if (wasOne && !isLong) {
    // They chose another one, and are still on their way to it.
    const chosen = preferred[itemOf(kind, look.case)];
    return { text, better: chosen !== undefined && nameOfWay(chosen) !== nameWay(made) ? inOne : null };
  }

  const way = whole ? inOne : lastLayerWay(step, false, preferred)!;
  const isBetter = whole || miss || turns > count(way.walks) + EXTRA_TURNS;
  // The right algorithm, from another side than the one where it does it all.
  const wasTurned = kind === 'pll' && look.looks[0].id === look.case;
  const instead = wasOne || miss ? '' : !whole ? sooner(look)
    : wasTurned ? `One ${name} perm was enough, held right: ${lower(see)}`
      : `Instead of ${looks.toLowerCase()}, try one${kind === 'pll' ? `: this is the ${name} perm` : ''}.`;
  return { text, ...(instead && { instead }), better: isBetter ? { ...way, headline: [way.headline[0], used(turns)], own: own(review, step, { pieces: LAST_LAYER }, turns, count(way.walks)) } : null };
}

const lower = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

/** For two looks that are right for now: the longer wait of the two, and when that one could have been seen. */
function sooner({ looks }: LastLayerStep): string {
  const waits = looks.slice(0, 2).map(({ looking }) => looking ?? 0);
  const longest = waits.indexOf(Math.max(...waits));
  if (waits[longest] < LONG_LOOK_MS) return '';
  return `${longest ? 'Seeing the corners' : 'Seeing the case'} took ${seconds(waits[longest])}: ${SEE_SOONER[longest]}.`;
}

/** How many times as many turns as it takes can still be one algorithm. */
const ONE_WAY = 1.5;

/** Another algorithm for the case of one look, if it's clearly easier than theirs and they haven't chosen one yet. */
function easierWay(review: Review, step: StepReview, { from, to, turning }: LookTaken, preferred: Preferred): Required<Omit<Lesson, 'text'>> | null {
  const { states, turns } = review;
  const state = states[step.from + from];
  const reading = recognise(state, step.hold);
  if (!('case' in reading)) return null;
  const { case: it } = reading;
  const item = itemOf(it.step, it.id);
  const made = turns.slice(step.from + from, step.from + to);
  if (preferred[item] !== undefined || handTurns(made) > ONE_WAY * it.algs[0].moves + 1) return null;
  const theirs = nameWay(made);
  const tip = suggestion(it, theirs, turning ?? 0);
  const way = tip && wholeLook(state, step.hold, { ...preferred, [item]: tip.alg });
  if (!tip || !way) return null;
  // Without the top turns around them: those are another matter each time.
  const [now, before] = [tip.alg, theirs].map((text) => readChunks(text).moves);
  return {
    instead: `Instead of your ${before}-turn ${called(it)}, try this one: ${tip.why[0].toLowerCase()}${tip.why.slice(1)}.`,
    better: {
      headline: now < before ? [`${plural(now, 'turn')}.`, `Yours has ${before}.`] : [`${tip.why}.`, ''], walks: [way.walk],
      practice: { items: [item], state }, choice: { ...tip, item, theirs },
      ...(now < before && { own: own(review, step, { pieces: LAST_LAYER }, before, now) }),
    },
  };
}

const called = ({ id, name, step }: Case) => (step === 'pll' ? `${name} perm` : name === id ? 'algorithm' : name);

/** In one look, or in two. Null if there's nothing left but to turn the top. */
function lastLayerWay({ state, hold }: StepReview, whole: boolean, preferred: Preferred): Better | null {
  const one = wholeLook(state, hold, preferred);
  if (!one) return null;
  const looks = whole ? [one] : lookByLook(state, hold, preferred);
  const walks = looks.map(({ walk }) => walk);
  return { headline: [`${plural(count(walks), 'turn')}.`, ''], walks, practice: { items: looks.map(({ item }) => item), state } };
}
