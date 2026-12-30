import { type CrossEdge, type Route, crossHints, mergedText, planCross, restText, reviewCross, turnHints } from '../cross';
import { type AlgStep, COLOUR, type Hold, SOLVING_HOLD, heldText, readAlg } from '../cube/hold';
import { type Face, type Turn, applyTurn, applyTurns, formatTurns, isSolved, parseTurns } from '../cube/state';
import { EXTRA_TURNS, type Idea as PairIdea, SLOTS, type Slot, type Way, chooseNext, crossDone, pairName, pairSolved, reviewPair, tellTurns, waysToSolve } from '../f2l';
import {
  type Case, type Choice, type Written, HANDLES, TWO_LOOK_OLL, TWO_LOOK_PLL, afterTop, algorithms, caseOf, describe, lookCase, mentions, moving, nameOfWay, readChunks, readyState, recipe, recognise, suggestion, tellAlgorithm, telling, twoLook,
} from '../lastlayer';
import { type Attempt, type ItemId, LOOK_FIRST, type Made, type ShownWay, type UsualWay, kindOf, usualWay } from '../training';
import type { Highlight } from '../view3d';
import { type Preferred, caseIn, itemOf, wanted } from './coaches';

/**
 * What the coaches know, as something to play on the cube: a few turns at a time, each with one sentence
 * and the pieces it's about. The whole app shows it in the same way. All of it is plain data, for the worker.
 */
export interface Idea {
  /** Empty for turns that speak for themselves. */
  text: string;
  /** Said before it, where someone is led through turn by turn: what to look at. */
  look?: string;
  /** As written for whoever holds the cube that way. None if it's only something to see. */
  turns: readonly AlgStep[];
  /** Written together with the turns before it. */
  joins?: boolean;
  /** What's in colour meanwhile. */
  lit: Highlight;
  /** What the sentence is about. The cube swings round if it can't be seen. */
  about: readonly string[];
  /** A turn that could have been made here. It's only begun. */
  instead?: Turn;
}

export interface Walk {
  start: string;
  hold: Hold;
  /** Turns from `start` that were made before the first idea. */
  before: readonly AlgStep[];
  ideas: readonly Idea[];
}

/** Something to say, without any turns. */
export type Hint = Pick<Idea, 'text' | 'lit' | 'about'>;
/** A way to do it from here, and what to give away of it before the turns, a little more each time. */
export interface Plan { walk: Walk; hints: readonly Hint[] }

/** A finished go, looked back on. */
export interface Story {
  /** The fewest turns it takes, or a good way takes, and how many were used. */
  best: number;
  used: number;
  /** Turns that were still left when a blind cross ended. */
  left: number;
  /** There's nothing in it to learn from. */
  fine: boolean;
  /** Their own turns, as far as the one thing to learn. */
  yours: Walk | null;
  better: Walk | null;
}

export const turnsIn = ({ before, ideas }: Walk): AlgStep[] => [...before, ...ideas.flatMap(({ turns }) => turns)];
/** How many there are to see. */
export const countIn = (walk: Walk): number => turnsIn(walk).length;
/** As a person counts them: turning the whole cube is none. */
export const countOf = (walk: Walk): number => turnsIn(walk).filter(({ turns }) => turns.length).length;
const stateAfter = (state: string, steps: readonly AlgStep[]) => steps.flatMap(({ turns }) => turns).reduce(applyTurn, state);
export const endOf = (walk: Walk): { state: string; hold: Hold } =>
  ({ state: stateAfter(walk.start, turnsIn(walk)), hold: turnsIn(walk).at(-1)?.hold ?? walk.hold });
/** Turns in cube names, as someone holding it like this would write them. */
export const written = (hold: Hold, turns: string): AlgStep[] => readAlg(heldText(hold, turns), hold);

const CENTRES = ['U', 'F', 'R', 'B', 'L'];
/** The four white edges and the centres they belong to. */
export const CROSS_PIECES: readonly string[] = [...CENTRES, 'UF', 'UR', 'UB', 'UL'];
/** The two pieces of a pair and the centres they go between. */
export const pairPieces = (slot: Slot): readonly string[] => [...slot, slot, `U${slot}`];
const ALL_PAIRS = [...new Set(SLOTS.flatMap(pairPieces))];
export const LAST_LAYER: readonly string[] = ['D', 'DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'];

/** What to keep in colour while something is practised, from the cube it starts with. Null is everything: a last layer has to be known as it is. */
export function litFor(item: ItemId, start: string): Highlight | null {
  switch (kindOf(item)) {
    case 'cross': return { pieces: CROSS_PIECES };
    case 'f2l': return { pieces: pairPieces(wanted(item, start)[0]) };
    case 'look': return { pieces: [...new Set([...CROSS_PIECES, ...ALL_PAIRS])] };
    default: return null;
  }
}

/** The way that's taught for something on this cube. `start` is where the go began. Null if there's nothing left to do, or no one way. */
export function planFor(item: ItemId, start: string, state: string, hold: Hold, preferred: Preferred): Plan | null {
  switch (kindOf(item)) {
    case 'cross': return crossLesson(state, hold);
    // With another pair broken up on the way, only going back helps.
    case 'f2l': return SLOTS.some((slot) => pairSolved(start, slot) && !pairSolved(state, slot)) ? null : pairLesson(state, wanted(item, start)[0], hold);
    case 'look': return crossDone(state) ? nextPairPlan(state, hold) : item === LOOK_FIRST ? crossPlan(state, hold) : crossBack(state, hold);
    default: {
      const whole = wholeLook(state, hold, preferred);
      if (!whole) return null;
      const { ideas } = whole.walk;
      // The top and what there is to see, in one go.
      const seen = ideas.slice(0, ideas.findIndex(({ turns }) => !turns.length) + 1);
      return { walk: whole.walk, hints: [{ ...seen.at(-1)!, text: seen.map(({ text }) => text).join(' ') }] };
    }
  }
}

/** What there is to say about a finished go. Null if that's nothing. */
export const storyOf = (item: ItemId, made: Made, hold: Hold): Story | null =>
  (kindOf(item) === 'cross' ? crossStory(made, hold) : kindOf(item) === 'f2l' ? pairStory(made, hold) : null);

const about = (edges: readonly string[]) => edges.map((edge) => `U${edge}`);
const crossLight = (edges: readonly string[]): Highlight =>
  (edges.length ? { pieces: [...CENTRES, ...about(edges)], quiet: CROSS_PIECES } : { pieces: CROSS_PIECES });
const crossIdea = (text: string, edges: readonly CrossEdge[], turns: readonly AlgStep[]): Idea => ({ text, turns, lit: crossLight(edges), about: about(edges) });

/** `before` are turns that were already made from `start`. */
export function crossWalk(route: Route, hold: Hold, start: string, before: readonly AlgStep[] = []): Walk {
  let opening = '';
  // The first hint only says where to look, for someone who wants to find it alone.
  const ideas = crossHints(route).slice(1).flatMap(({ text, edges, from, to }): Idea[] => {
    if (from === to) { opening = text!; return []; }
    return [crossIdea(text ?? ((from ? '' : opening) || restText(route, from, to)), edges, written(hold, formatTurns(route.turns.slice(from, to))))];
  });
  return { start, hold, before, ideas };
}

/** The easiest of the shortest ways. */
function shortest(state: string, hold: Hold): Route {
  const { best, route, others } = planCross(state, hold);
  return [route, ...others].find(({ turns }) => turns.length === best)!;
}

/** Null if there's nothing left to do. */
export function crossPlan(state: string, hold: Hold): Plan | null {
  const route = shortest(state, hold);
  if (!route.turns.length) return null;
  const [{ text, edges }] = crossHints(route);
  const walk = crossWalk(route, hold, state);
  return { walk, hints: [crossIdea(text!, edges, []), walk.ideas[0]] };
}

/** The same for the cube in their hands: a hint and an idea for every turn, so that both change with each one they make. Turns that bring in an edge together are written together. */
function crossLesson(state: string, hold: Hold): Plan | null {
  const plan = crossPlan(state, hold);
  if (!plan) return null;
  const route = shortest(state, hold);
  const told = turnHints(state, route);
  const placing = route.jobs.map(({ places }) => !!places);
  const ideas = written(hold, formatTurns(route.turns)).map((turn, i): Idea => (
    // Lining the centers up at the end belongs to the last edge.
    { ...crossIdea(told[i].idea, told[i].edges, [turn]), look: told[i].look, joins: i > 0 && (!placing[i - 1] || !placing.slice(i).some((places) => places)) }));
  return { ...plan, walk: { ...plan.walk, ideas } };
}

export function crossStory({ start, turns: made }: Made, hold: Hold): Story {
  const review = reviewCross(start, made, hold);
  const { best, used, left, takeaway } = review;
  const own = written(hold, formatTurns(review.turns.map(({ turn }) => turn)));
  /** The best way on after this many of their own turns, if those were any good. */
  const wayOn = (after: number, state: string): Walk | null => {
    const route = shortest(state, hold);
    return after + route.turns.length === best ? crossWalk(route, hold, start, own.slice(0, after)) : null;
  };
  const story = { best, used, left, fine: review.solved && review.verdict !== 'longer' };
  if (review.verdict === 'best' && review.solved) return { ...story, yours: null, better: null };

  const turnsBy = (reported: number) => review.turns.filter(({ to }) => to <= reported).length;
  const better = (review.better ? wayOn(turnsBy(review.better.from), review.better.state)
    : review.verdict === 'best' ? wayOn(own.length, applyTurns(start, made)) : null) ?? wayOn(0, start);
  if (!takeaway) return { ...story, yours: null, better };

  const isAboutAnother = takeaway.kind === 'missed' || takeaway.kind === 'centres';
  const at = isAboutAnother ? turnsBy(takeaway.better.from) : takeaway.turn;
  const yours = (...ideas: Idea[]): Walk => ({ start, hold, before: [], ideas });
  if (isAboutAnother && at + takeaway.better.route.turns.length === best) {
    // It says how the best way goes on, so that says it, once they've seen their own.
    const walk = crossWalk(takeaway.better.route, hold, start, own.slice(0, at));
    const [first, ...rest] = walk.ideas;
    return { ...story, yours: yours(crossIdea('', [], own)), better: { ...walk, ideas: [crossIdea(takeaway.text, takeaway.edges, first.turns), ...rest] } };
  }
  return {
    ...story, better,
    yours: yours(
      ...(at ? [crossIdea('', [], own.slice(0, at))] : []),
      isAboutAnother ? { ...crossIdea(takeaway.text, takeaway.edges, []), instead: takeaway.better.route.turns[0] }
        : crossIdea(takeaway.text, takeaway.edges, own.slice(at, at + 1)),
    ),
  };
}

export function pairWalk({ slot, rotation, hold, steps }: Way, start: string, held: Hold): Walk {
  const idea = (text: string, turns: readonly AlgStep[]) => pairIdea(slot, text, turns);
  return {
    start, hold: held, before: [],
    ideas: [...(rotation ? [idea(rotation.say, readAlg(rotation.text, held))] : []), ...steps.map(({ say, turns }) => idea(say, written(hold, turns)))],
  };
}
export const pairIdea = (slot: Slot, text: string, turns: readonly AlgStep[]): Idea => ({ text, turns, lit: { pieces: pairPieces(slot) }, about: [slot, `U${slot}`] });

/** Null while the cross is open, or if this pair is in. */
export function pairPlan(state: string, slot: Slot, hold: Hold): Plan | null {
  const [way] = waysToSolve(state, slot, hold);
  if (!way) return null;
  const walk = pairWalk(way, state, hold);
  return { walk, hints: [walk.ideas[0]] };
}

/** What every step is for. */
const PAIR_GOALS: Record<PairIdea, string> = { separate: 'Free them up.', pair: 'Pair them up.', insert: 'Easy insert.' };

/** The same for the cube in their hands, turn by turn: why first, and then what each turn does to the two pieces. */
function pairLesson(state: string, slot: Slot, hold: Hold): Plan | null {
  const plan = pairPlan(state, slot, hold);
  if (!plan) return null;
  const [{ steps }] = waysToSolve(state, slot, hold);
  const told = tellTurns(state, { slot, steps });
  const { walk } = plan;
  const whole = walk.ideas.slice(0, -steps.length).map((idea) => ({ ...idea, look: '' }));
  const ideas = walk.ideas.slice(-steps.length).flatMap((step, i) => step.turns.map((turn, k): Idea => (
    { ...step, look: PAIR_GOALS[steps[i].idea], text: k ? told[i][k] : step.text, turns: [turn], joins: k > 0 })));
  return { ...plan, walk: { ...walk, ideas: [...whole, ...ideas] } };
}

/** For someone who got lost with a side open. */
const crossBack = (state: string, hold: Hold): Plan => ({ walk: crossPlan(state, hold)!.walk, hints: [crossIdea('Bring the white cross back first.', [], [])] });

/** The easiest pair to go on with, for someone who lost track: which one, and then how it begins. Null if all are in. */
function nextPairPlan(state: string, hold: Hold): Plan | null {
  const choice = chooseNext(state, hold);
  if (!choice) return null;
  const { slot, way } = choice;
  const walk = pairWalk(way, state, hold);
  return { walk, hints: [pairIdea(slot, `Go for the ${pairName(slot)} pair.`, []), walk.ideas[0]] };
}

/** What comes next in a solve, before the last layer: which pieces, and the way. */
export interface NextUp {
  step: 'cross' | 'f2l';
  /** What to look for: "White-red", "Green-red pair". */
  name: string;
  walk: Walk;
}

/** For someone who's stuck. `hadCross`: the white cross was done before, so if it isn't now, that's a side they opened for a pair. */
export function nextUp(state: string, hold: Hold, hadCross: boolean): NextUp | null {
  const cross = crossLesson(state, hold)?.walk;
  if (cross && !hadCross) return { step: 'cross', name: named(`white-${COLOUR[cross.ideas[0].about[0][1] as Face]}`), walk: cross };
  const between = cross ? endOf(cross).state : state;
  const choice = chooseNext(between, hold);
  const pair = choice && pairLesson(between, choice.slot, hold);
  if (!pair) return cross ? { step: 'cross', name: 'White cross', walk: cross } : null;
  return { step: 'f2l', name: named(`${pairName(choice.slot)} pair`), walk: { ...pair.walk, start: state, ideas: [...cross?.ideas ?? [], ...pair.walk.ideas] } };
}
const named = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** Null if no pair went in. */
export function pairStory({ start, turns: made, times }: Made, hold: Hold): Story | null {
  // They may look for as long as they like first, so the wait before the first turn doesn't count.
  const review = reviewPair({ start, turns: made, times, from: times[0], hold });
  if (!review) return null;
  const { slot, turns: used, costs: [cost] } = review;
  const [best] = waysToSolve(start, slot, hold);
  const way = review.better ?? (used > best.count ? best : null);
  // Quick hands make up for detours in a solve, but a practice go is about the turns.
  const story = { best: Math.min(best.count, used), used, left: 0, fine: !cost && used < best.count + EXTRA_TURNS, better: way && pairWalk(way, start, hold) };
  if (!cost) return { ...story, yours: null };

  const { turns, at } = counted(parseTurns(made));
  const steps = written(hold, formatTurns(turns));
  // It begins with how many turns it takes and took, and those are above it already.
  const text = cost.kind === 'turns' ? review.say.slice(review.say.indexOf('. ') + 2) : review.say;
  const from = at[cost.from];
  return {
    ...story,
    yours: {
      start, hold, before: [],
      ideas: [...(from ? [pairIdea(slot, '', steps.slice(0, from))] : []), pairIdea(slot, text, steps.slice(from, at[cost.to - 1] + 1))],
    },
  };
}

/** Quarter turns as a person counts them, and which of those each is part of. One that was undone counts: it was made. */
function counted(made: readonly Turn[]): { turns: Turn[]; at: number[] } {
  const turns: Turn[] = [];
  const at = made.map((turn) => {
    const last = turns.at(-1);
    if (last?.face === turn.face && last.quarters === turn.quarters && turn.quarters !== 2) turns[turns.length - 1] = { face: turn.face, quarters: 2 };
    else turns.push(turn);
    return turns.length - 1;
  });
  return { turns, at };
}

/** The turns of a go as `storyOf` counts them. A cross forgives one that's taken straight back. */
export const countedText = (item: ItemId, made: readonly Turn[]): string => (kindOf(item) === 'cross' ? mergedText(made) : formatTurns(counted(made).turns));

const TOPS = ['', 'U', 'U2', "U'"];
const isTop = (text: string) => TOPS.includes(text);
const topOf = ({ chunks: [{ text }] }: Pick<Written, 'chunks'>) => Math.max(0, TOPS.indexOf(text));

/** What to see, and then the algorithm in the pieces it's learned in. A top turn it begins with comes first, unless it's `seenFirst`. */
function algorithmWalk(alg: Written, start: string, hold: Hold, see: Hint, why: string, { after = 0, seenFirst = false } = {}): Walk {
  const lit: Highlight = { pieces: moving(alg, hold) };
  let now = hold;
  const read = (text: string) => {
    const turns = readAlg(text, now);
    now = turns.at(-1)?.hold ?? now;
    return turns;
  };
  const [first, ...rest] = alg.chunks.map(({ text }) => text);
  const top = isTop(first) ? [{ ...see, text: seenFirst ? '' : TOP_FIRST, about: [], turns: read(first) }] : [];
  const seen = [{ ...see, turns: [] }];
  const parts = [...(top.length ? rest : [first, ...rest]), ...(after ? [TOPS[after]] : [])];
  return {
    start, hold, before: [],
    ideas: [...(seenFirst ? [...seen, ...top] : [...top, ...seen]), ...parts.map((text, i) => ({ text: i ? '' : why, turns: read(text), lit, about: [] }))],
  };
}
const TOP_FIRST = 'Turn the top first.';

/** What a case is called, if it's called anything, and what to look for. That's only true from where the first algorithm is done. */
function seeing(it: Case, state: string, isReady = true): Hint {
  const isPll = it.step === 'pll';
  const about = isPll ? telling(state) : LAST_LAYER;
  const name = it.name === it.id && !isPll ? '' : `${it.name}.`;
  return { text: `${name} ${isReady ? it.look : ''}`.trim(), lit: isPll ? { pieces: about } : { colour: 'D' }, about };
}
const BASICS: ReadonlySet<string> = new Set([...TWO_LOOK_OLL, ...TWO_LOOK_PLL]);
/**
 * Why it works, if this is the algorithm that was written about, or else what it's made of. Where nobody has looked at
 * the case yet, `isMet` is false, and a comparison with another one they may not know says nothing.
 */
function whyOf(it: Case, { key, chunks }: Pick<Choice, 'key' | 'chunks'>, isMet = true): string {
  if (it.idea && key === it.algs[0].text && (isMet || mentions(it).every((id) => BASICS.has(id)))) return it.idea;
  return chunks.some(({ name }) => name) ? `${recipe({ chunks: isTop(chunks[0].text) ? chunks.slice(1) : chunks })}.` : '';
}

/** One look at the last layer: what there is to see, and how it goes. */
export interface Look { item: ItemId; walk: Walk }

/** The case on this cube, with the algorithm they use for it. Null unless there's one left to do. */
export function wholeLook(state: string, held: Hold, preferred: Preferred): Look | null {
  const reading = recognise(state, held);
  if (!('case' in reading)) return null;
  const { case: it, hold, ways: [{ before }] } = reading;
  const item = itemOf(it.step, it.id);
  const [alg] = algorithms(it, preferred[item], state, hold);
  return { item, walk: algorithmWalk(alg, state, hold, seeing(it, state, topOf(alg) === before), whyOf(it, alg, false), alg) };
}

/** The same in two looks, where one isn't known yet: the case for each, and how it goes. */
export function lookByLook(state: string, held: Hold, preferred: Preferred): Look[] {
  const whole = wholeLook(state, held, preferred);
  const [first, second] = twoLook(state, held);
  if (!whole || !second) return whole ? [whole] : [];
  const step = kindOf(whole.item) as 'oll' | 'pll';
  const lit: Highlight = step === 'oll' ? { colour: 'D' } : { pieces: LAST_LAYER };
  const walk = algorithmWalk(afterTop(first.alg, first.before), state, whole.walk.hold, { text: first.hint.see, lit, about: [] }, `${recipe(first.alg)}.`);
  const { state: next, hold } = endOf(walk);
  return [{ item: itemOf(step, lookCase(first.id)), walk }, ...lookByLook(next, hold, preferred).filter(({ item }) => kindOf(item) === step)];
}

/** A case as it's met, with the algorithm they use for it. */
export function caseWalk(item: ItemId, preferred?: string): Walk {
  const it = caseOf(caseIn(item));
  const start = readyState(it);
  const [alg] = algorithms(it, preferred);
  return algorithmWalk(alg, start, SOLVING_HOLD, seeing(it, start), whyOf(it, alg), { after: alg.after, seenFirst: true });
}

/** The algorithm someone uses for a last-layer case, and how. `goes` are those at this case, oldest first. */
export function waysOf(item: ItemId, goes: readonly Attempt[]): { usual: UsualWay; /** Null until it's clear. */ theirs: string | null } {
  const usual = usualWay(goes, nameOfWay);
  // Turns nobody else uses may have been a detour that happened to work.
  const isTheirs = usual.alg !== null && (usual.times >= OFTEN || caseOf(caseIn(item)).algs.some(({ text }) => text === usual.alg));
  return { usual, theirs: isTheirs ? usual.alg : null };
}
const OFTEN = 2;

/** One algorithm for a case, to choose from. */
export interface Option extends Choice {
  /** What there is to know about it in a few words, or why it's better than theirs. */
  about: string;
}

export interface Options {
  /** One that's clearly better than theirs first, then as they're listed, and what's only theirs last. */
  all: Option[];
  /** Keys: the one that's taught, the one they use, and one that's clearly better. That's only there until they've chosen. */
  chosen: string;
  theirs: string | null;
  better: string | null;
  /** How they do it, as their goes show. */
  usual: UsualWay;
}

/** Every algorithm for a case that can be chosen, their own among them. */
export function choicesFor(item: ItemId, preferred: string | undefined, goes: readonly Attempt[], taught = preferred): Options {
  const it = caseOf(caseIn(item));
  const { usual, theirs } = waysOf(item, goes);
  const tip = theirs && preferred === undefined ? suggestion(it, theirs, usual.turnMs ?? 0) : null;
  const chosen = algorithms(it, taught)[0];
  const read = (...texts: (string | null | undefined)[]) => texts.flatMap((text) => (text ? algorithms(it, text).slice(0, 1) : []));
  const listed = algorithms(it);
  const isSame = (a: Choice, b: Choice) => a.key === b.key || (!listed.some(({ key }) => key === b.key) && nameOfWay(a.key) === nameOfWay(b.key));
  const all = [...read(tip?.alg), ...listed, ...read(preferred, taught, theirs)].filter((choice, i, list) => list.findIndex((one) => isSame(one, choice)) === i);
  return {
    all: all.map((choice) => ({ ...choice, about: tip?.alg === choice.key ? tip.why : describe(readChunks(choice.key)) })),
    chosen: chosen.key, theirs: theirs && all.find(({ key }) => nameOfWay(key) === theirs)!.key, better: tip?.alg ?? null, usual,
  };
}

/** The algorithm that's being shown in a drill, whichever side it's done from. */
export function drilled(item: ItemId, { alg: index, top, front, from }: ShownWay, preferred: Preferred): Walk {
  const it = caseOf(caseIn(item));
  const alg = algorithms(it, preferred[item])[index];
  return algorithmWalk(afterTop(alg, top), from, { up: 'D', front }, seeing(it, from, !topOf(alg)), whyOf(it, alg));
}

/** The same for the cube in their hands, in patterns small enough to remember: what to see and why it works first, and then what each pattern and each turn does. */
export function drillLesson(item: ItemId, way: ShownWay, preferred: Preferred): Walk {
  const walk = drilled(item, way, preferred);
  const { chunks } = afterTop(algorithms(caseOf(caseIn(item)), preferred[item])[way.alg], way.top);
  const [seen] = walk.ideas.filter(({ turns }) => !turns.length);
  const [top, parts] = [walk.ideas.slice(0, walk.ideas.indexOf(seen)), walk.ideas.slice(walk.ideas.indexOf(seen) + 1)];
  const told = tellAlgorithm({ chunks: chunks.slice(top.length) });
  const [{ lit }] = parts;
  let at = 0;
  const turns = parts.flatMap((part) => part.turns);
  return {
    ...walk,
    ideas: [
      ...top.map((idea) => ({ ...idea, look: '' })),
      ...told.flatMap(({ pattern, goal, turns: does }, i) => does.map((does, k): Idea => {
        const made = { turns: [turns[at++]], joins: k > 0 };
        return i || k ? { look: pattern, text: (!k && goal) || does, lit, about: [], ...made } : { ...seen, look: seen.text, text: parts[0].text || goal || does, ...made };
      })),
    ],
  };
}

/** The same in the pieces a hand makes in one go, each with one thing to think. Only for the algorithms somebody wrote that for. */
export function handLesson(item: ItemId, way: ShownWay, preferred: Preferred): Walk {
  const it = caseOf(caseIn(item));
  const alg = algorithms(it, preferred[item])[way.alg];
  if (alg.key !== it.algs[0].text) return drillLesson(item, way, preferred);
  const { top, idea, parts } = HANDLES[it.id];
  // R2 may be the end of one piece and the beginning of the next.
  const written = afterTop({ ...alg, chunks: parts.map(([text]) => ({ text, name: null })) }, way.top);
  const see = seeing(it, way.from);
  const walk = algorithmWalk(written, way.from, { up: 'D', front: way.front }, see, '');
  const pieces = walk.ideas.filter(({ turns }) => turns.length);
  // The top may have to be turned first.
  const first = pieces.length - parts.length;
  return {
    ...walk,
    ideas: pieces.map((piece, i): Idea => ({
      ...piece, lit: see.lit, look: i < first ? top : idea, text: i < first ? [top, idea].filter(Boolean).join(' ') : parts[i - first][1] || idea,
    })),
  };
}

/** Only the top still has to be turned. Null if that isn't so. */
export function lastTurn(state: string, hold: Hold): Walk | null {
  const turn = [hold.up, `${hold.up}2`, `${hold.up}'`].find((one) => isSolved(applyTurns(state, one)));
  if (!turn) return null;
  return { start: state, hold, before: [], ideas: [{ text: 'Only the top is left.', look: '', turns: written(hold, turn), lit: { pieces: LAST_LAYER }, about: [] }] };
}

/** How many of these turns are done after this many quarter turns. */
export function doneOf(steps: readonly AlgStep[], quarters: number): number {
  let sum = 0;
  return steps.filter(({ turns }) => (sum += turns.reduce((all, turn) => all + (turn.quarters === 2 ? 2 : 1), 0)) <= quarters).length;
}
