import { type CrossEdge, type Route, crossHints, mergedText, planCross, restText, reviewCross, turnHints } from '../cross';
import { type AlgStep, COLOUR, type Hold, readAlg } from '../cube/hold';
import { type Face, type Turn, applyTurn, applyTurns, formatTurns, parseTurns, placeAfter } from '../cube/state';
import { EXTRA_TURNS, SLOTS, type Slot, type Step, type Way, chooseNext, crossDone, pairGoals, pairName, pairSolved, recapOf, reviewPair, waysToSolve } from '../f2l';
import { type ItemId, LOOK_FIRST, type Made, kindOf } from '../training';
import type { Highlight } from '../view3d';
import { type Preferred, wanted } from './coaches';
import { lastLayerLight, lastLayerPlan } from './looks';
import { type Idea, type Plan, type Story, type Walk, endOf, stateAfter, turnsIn, written } from './walk';

export * from './looks';
export * from './walk';

const CENTRES = ['U', 'F', 'R', 'B', 'L'];
/** The four white edges and the centres they belong to. */
export const CROSS_PIECES: readonly string[] = [...CENTRES, 'UF', 'UR', 'UB', 'UL'];
/** The two pieces of a pair and the centres they go between. */
export const pairPieces = (slot: Slot): readonly string[] => [...slot, slot, `U${slot}`];
const ALL_PAIRS = [...new Set(SLOTS.flatMap(pairPieces))];

/** What to keep in colour while something is practised, from the cube it starts with. Null is everything: a last layer has to be known as it is. */
export function litFor(item: ItemId, start: string): Highlight | null {
  switch (kindOf(item)) {
    case 'cross': return { pieces: CROSS_PIECES };
    case 'f2l': return { pieces: pairPieces(wanted(item, start)[0]) };
    case 'look': return { pieces: [...new Set([...CROSS_PIECES, ...ALL_PAIRS])] };
    default: return lastLayerLight(item, start);
  }
}

/** The way that's taught for something on this cube. `start` is where the go began. Null if there's nothing left to do, or no one way. */
export function planFor(item: ItemId, start: string, state: string, hold: Hold, preferred: Preferred): Plan | null {
  switch (kindOf(item)) {
    case 'cross': return crossLesson(state, hold);
    // With another pair broken up on the way, only going back helps.
    case 'f2l': return SLOTS.some((slot) => pairSolved(start, slot) && !pairSolved(state, slot)) ? null : pairLesson(state, wanted(item, start)[0], hold);
    case 'look': return crossDone(state) ? nextPairPlan(state, hold) : item === LOOK_FIRST ? crossPlan(state, hold) : crossBack(state, hold);
    default: return lastLayerPlan(state, hold, preferred, item);
  }
}

/** What there is to say about a finished go. Null if that's nothing. */
export const storyOf = (item: ItemId, made: Made, hold: Hold): Story | null =>
  (kindOf(item) === 'cross' ? crossStory(made, hold) : kindOf(item) === 'f2l' ? pairStory(made, hold) : null);

const about = (edges: readonly string[]) => edges.map((edge) => `U${edge}`);
const crossLight = (edges: readonly string[]): Highlight =>
  (edges.length ? { pieces: [...CENTRES, ...about(edges)], quiet: CROSS_PIECES } : { pieces: CROSS_PIECES });
/** Not only which edges, but also where they go. */
const withGoals = (lit: Highlight, goals: NonNullable<Highlight['goals']>): Highlight => (goals.length ? { ...lit, goals } : lit);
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
  const [first] = walk.ideas;
  const [told] = turnHints(state, route);
  return { walk, hints: [crossIdea(text!, edges, []), told.idea === first.text ? { ...first, lit: withGoals(first.lit, told.goals) } : first] };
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
    { ...crossIdea(told[i].idea, told[i].edges, [turn]), lit: withGoals(crossLight(told[i].edges), told[i].goals), look: told[i].look, joins: i > 0 && (!placing[i - 1] || !placing.slice(i).some((places) => places)) }));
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

/** A way as something to play, a step at a time. */
export function pairWalk(way: Way, start: string, held: Hold): Walk {
  return wayWalk(way, start, held, ({ say, turns }) => [pairIdea(way.slot, say, written(way.hold, turns))]);
}
function wayWalk({ slot, rotation, steps }: Way, start: string, held: Hold, ideasOf: (step: Step, at: number) => Idea[]): Walk {
  return {
    start, hold: held, before: [], recap: recapOf(steps.map(({ key }) => key)),
    ideas: [...(rotation ? [{ ...pairIdea(slot, rotation.say, readAlg(rotation.text, held)), look: '' }] : []), ...steps.flatMap(ideasOf)],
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

/** The same for the cube in their hands: for every turn what's wrong, what it does with the two pieces, and where those go. */
function pairLesson(state: string, slot: Slot, hold: Hold): Plan | null {
  const [way] = waysToSolve(state, slot, hold);
  if (!way) return null;
  const goals = pairGoals(slot, state, way.steps);
  const walk = wayWalk(way, state, hold, ({ lines, turns }, at) => written(way.hold, turns).map((turn, i): Idea => {
    const idea = pairIdea(slot, lines[i].text, [turn]);
    return { ...idea, lit: withGoals(idea.lit, goals[at][i]), look: lines[i].look, joins: i > 0 };
  }));
  return { walk, hints: [walk.ideas[0]] };
}

/** For someone who got lost with a side open. */
const crossBack = (state: string, hold: Hold): Plan => ({ walk: crossPlan(state, hold)!.walk, hints: [crossIdea('Bring the white cross back first.', [], [])] });

/** The easiest pair to go on with, for someone who lost track: which one, and then how it begins. Null if all are in. */
function nextPairPlan(state: string, hold: Hold): Plan | null {
  const choice = chooseNext(state, hold);
  if (!choice) return null;
  const { slot } = choice;
  const { walk } = pairPlan(state, slot, hold)!;
  return { walk, hints: [pairIdea(slot, `Go for the ${pairName(slot)} pair.`, []), walk.ideas[0]] };
}

/** What comes next in a solve, before the last layer: which pieces, and the way. */
export interface NextUp {
  step: 'cross' | 'f2l';
  /** What to look for: "Red edge", "Green-red pair". */
  name: string;
  walk: Walk;
}

/** For someone who's stuck. `hadCross`: the white cross was done before, so if it isn't now, that's a side they opened for a pair. */
export function nextUp(state: string, hold: Hold, hadCross: boolean): NextUp | null {
  const cross = crossLesson(state, hold)?.walk;
  if (cross && !hadCross) return { step: 'cross', name: edgeName(cross.ideas[0]), walk: cross };
  const between = cross ? endOf(cross).state : state;
  const choice = chooseNext(between, hold);
  const pair = choice && pairLesson(between, choice.slot, hold);
  if (!pair) return cross ? { step: 'cross', name: 'White cross', walk: cross } : null;
  return { step: 'f2l', name: named(`${pairName(choice.slot)} pair`), walk: { ...pair.walk, start: state, ideas: [...cross?.ideas ?? [], ...pair.walk.ideas] } };
}
/** What to show of an idea that's told turn by turn. Half of its turn may be made already, and that has taken some of the places along. After a wrong turn it says nothing about where. */
export function litNow({ lit, turns: [step] }: Pick<Idea, 'lit' | 'turns'>, { isOff, ahead: [due] }: { isOff: boolean; ahead: readonly Turn[] }): Highlight {
  if (isOff) return { ...lit, goals: undefined };
  const made = due && step?.turns.length === 1 && step.turns[0].face === due.face ? (4 + step.turns[0].quarters - due.quarters) % 4 : 0;
  if (!made || !lit.goals?.some(({ rides }) => rides === due.face)) return lit;
  return { ...lit, goals: lit.goals.map((goal) => (goal.rides === due.face ? { ...goal, place: placeAfter(goal.place, { face: due.face, quarters: made }) } : goal)) };
}
/** Which edge it's mostly about. With all of them, it's the cross. */
export const edgeName = ({ about }: Idea): string => (about.length > 3 || !about.length ? 'White cross' : named(`${COLOUR[about[0][1] as Face]} edge`));
const named = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** Null if no pair went in. */
export function pairStory({ start, turns: made, times }: Made, hold: Hold): Story | null {
  // They may look for as long as they like first, so the wait before the first turn doesn't count.
  const review = reviewPair({ start, turns: made, times, from: times[0], hold });
  if (!review) return null;
  const { slot, turns: used, costs: [cost] } = review;
  const [best] = waysToSolve(start, slot, hold);
  // One turn more is as good: it may be the one that keeps the way the same however the top is turned.
  const isLonger = used > best.count + 1;
  const way = review.better ?? (isLonger ? best : null);
  // Quick hands make up for detours in a solve, but a practice go is about the turns.
  const story = { best: isLonger ? best.count : used, used, left: 0, fine: !cost && used < best.count + EXTRA_TURNS, better: way && pairWalk(way, start, hold) };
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

