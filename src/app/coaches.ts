import { SOLVING_HOLD, heldText } from '../cube/hold';
import { SOLVED, type Turn, applyTurns } from '../cube/state';
import { nextCross, planCross } from '../cross';
import { SLOTS, type Slot, caseOf as pairCaseOf, crossDone, isBack, pairCases, pairSolved, practiceAll, practicePair, waysToSolve } from '../f2l';
import {
  CASES, type CaseId, type Chunk, type EdgeShape, OLL, TWO_LOOK_OLL, algorithms, caseOf, edgeLook, edgeShape, edgesFor, edgesOriented, f2lSolved, fromBracket, habitIn, learningOrder, lookCase, matchAlg, nameOf, oriented,
  readyState, recognise, twins, twoLook,
} from '../lastlayer';
import { type Attempt, BACK_SLOTS, type CatalogueItem, type Coach, IN_A_ROW, type ItemId, LOOK_FIRST, LOOK_PAIRS, type Made, type NextTask, algCoach, isClean, isLastLayer, isRight, kindOf } from '../training';
import { shuffled } from '../training/random';

/** The names practice uses for cases: `f2l:top-front/right-r`, `oll:27`, `pll:T`. */
export const itemOf = (step: 'f2l' | 'oll' | 'pll', id: string): ItemId => `${step}:${step === 'oll' ? id.slice(4) : id}`;
/** Which OLL or PLL an item is. */
export const caseIn = (item: ItemId): CaseId => (kindOf(item) === 'oll' ? `OLL ${wholeOf(item).slice(4)}` : wholeOf(item).slice(4)) as CaseId;

/** The end of an algorithm is an item of its own, such as `pll:Jb/2` from the third bracket on: doing that isn't knowing the case. */
export const partOf = (item: ItemId, bracket: number): ItemId => `${item}/${bracket}`;
const wholeOf = (item: ItemId): ItemId => item.split('/')[0] as ItemId;
/** The bracket it begins at. */
export const bracketIn = (item: ItemId): number => (isLastLayer(item) ? Number(item.split('/')[1] ?? 0) : 0);
/** The algorithm they use, in its brackets. */
export const chunksOf = (item: ItemId, preferred: Preferred): readonly Chunk[] => {
  const [{ chunks }] = algorithms(caseOf(caseIn(item)), preferred[wholeOf(item)]);
  return /^U[2']?$/.test(chunks[0].text) ? chunks.slice(1) : chunks;
};
const parts = (preferred: Preferred): DirectCoach => {
  const { goal, over } = lastLayer(preferred);
  return algCoach({ algs: (item) => [fromBracket(chunksOf(item, preferred), bracketIn(item))!], goal, over });
};

/** One that never makes anyone wait. */
interface DirectCoach extends Coach { setups(item: ItemId, state: string): readonly string[]; start(item: ItemId): string }

const LINED_UP = new Set(['', 'D', 'D2', "D'"].map((top) => applyTurns(SOLVED, top)));

const SUNES: readonly ItemId[] = ['oll:27', 'oll:26'];
/** Both are one yellow corner, so what tells them apart is seen from the same side. */
const SUNE_OR_ANTISUNE = 'Corner front-left. Yellow in front: Sune. Front blank: Antisune.';

/** The algorithms someone prefers, for cases where that isn't the first one listed. */
export type Preferred = Readonly<Record<ItemId, string>>;

const lastLayer = (preferred: Preferred) => ({
  ...algCoach({
    algs: (item) => algorithms(caseOf(caseIn(item)), preferred[item]).map(({ text }) => text),
    goal: (item) => (kindOf(item) === 'pll' ? (state) => LINED_UP.has(state) : (state) => f2lSolved(state) && oriented(state)),
    over: f2lSolved,
    twin: (item) => {
      const own = caseOf(caseIn(item));
      const [twin] = twins(own);
      return twin ? itemOf(own.step, twin) : null;
    },
    angle: (item) => caseOf(caseIn(item)).look,
  }),
  whose: (turns: readonly Turn[]) => {
    const found = matchAlg(turns)?.case;
    const edges = found && edgesFor(found.id);
    return found ? { item: itemOf(found.step, found.id), name: edges ? edgeLook(edges).name : found.name } : null;
  },
  apart: (item: ItemId, other: ItemId) => (SUNES.includes(item) && SUNES.includes(other) ? SUNE_OR_ANTISUNE : caseOf(caseIn(other)).look),
});

/** The last-layer case on this cube. */
export function caseOn(state: string): ItemId | null {
  const reading = recognise(state, SOLVING_HOLD);
  return 'case' in reading ? itemOf(reading.case.step, reading.case.id) : null;
}
const wholeCases = (preferred: Preferred): DirectCoach => {
  const coach = lastLayer(preferred);
  // What the last go left behind may be just what comes next.
  return { ...coach, setups: (item, state) => (caseOn(state) === item ? [''] : coach.setups(item, state)) };
};

/** An OLL of the two that's only about its edges, and which ones those are. */
export const firstLookOf = (item: ItemId): EdgeShape | null => (kindOf(item) === 'oll' ? edgesFor(caseIn(item)) : null);
const edgesDone = (state: string) => f2lSolved(state) && edgesOriented(state);
/**
 * The first of two looks: the corners may lie any way, so they do. A solved top becomes one of the cases with these
 * edges, as often as each comes up. With corners left over, undoing the algorithm from another side makes a new one.
 */
const firstLooks = (preferred: Preferred): DirectCoach => {
  const whole = lastLayer(preferred);
  const own = algCoach({ algs: whole.solutions as (item: ItemId) => readonly string[], goal: () => edgesDone });
  const setups = (item: ItemId, state: string): string[] => {
    if (!f2lSolved(state) || !oriented(state)) return shuffled(own.setups(item, state), Math.random);
    const cases = OLL.filter((c) => edgeShape(readyState(c)) === firstLookOf(item) && !edgesOriented(readyState(c)));
    let left = Math.random() * cases.reduce((sum, { chance }) => sum + chance, 0);
    return whole.setups(itemOf('oll', (cases.find(({ chance }) => (left -= chance) < 0) ?? cases[0]).id), state);
  };
  return {
    solutions: whole.solutions, whose: whole.whose, apart: whole.apart, goal: () => edgesDone, over: f2lSolved, angle: (item) => edgeLook(firstLookOf(item)!).see,
    setups, start: (item) => applyTurns(SOLVED, setups(item, SOLVED)[0]),
  };
};

/** What keeps going wrong in an algorithm: the sentence about it, and the part to practise, from the bracket before it. */
export function habitOf(item: ItemId, goes: readonly Attempt[], preferred: Preferred): { said: string; part: ItemId | null } | null {
  const chunks = chunksOf(item, preferred);
  const found = habitIn(chunks, goes.slice(-RECENT_GOES).flatMap(({ mistake }) => (mistake?.kind === 'turn' ? [mistake] : [])));
  return found && { said: found.said, part: fromBracket(chunks, found.bracket - 1) === null ? null : partOf(item, found.bracket - 1) };
}
const RECENT_GOES = 8;

/** The part that goes wrong until it's gone right three times in a row, and then the whole. */
export function partFirst(part: ItemId, next: NextTask): NextTask {
  let isOver = false;
  return (done, skipped) => {
    const goes = done.filter(({ item }) => item === part);
    isOver ||= goes.slice(-IN_A_ROW).filter(isRight).length === IN_A_ROW || goes.length >= RECENT_GOES || skipped?.item === part;
    if (!isOver) return { item: part, mode: goes.length && isRight(goes.at(-1)!) ? 'test' : 'learn' };
    return next(done.filter((go) => !goes.includes(go)), skipped?.item === part ? undefined : skipped);
  };
}

/** After the first look comes whatever it left, from where the cube is: that's how it goes in a solve. `made` is the last go. */
export function withCorners(next: NextTask, made: () => Made | null, isKnown: (item: ItemId) => boolean): NextTask {
  /** The goes that only came along. `next` doesn't have to know about them. */
  const added = new Set<Attempt>();
  let along: ItemId | null = null;
  return (done, skipped) => {
    const last = done.at(-1);
    const came = along;
    along = null;
    if (last && last.item === came) added.add(last);
    const end = !came && last?.ok && firstLookOf(last.item) ? made() : null;
    const start = end && applyTurns(end.start, end.turns);
    const item = start && caseOn(start);
    if (item && kindOf(item) === 'oll') {
      along = item;
      return { item, start, mode: isKnown(item) ? 'test' : 'learn' };
    }
    return next(done.filter((go) => !added.has(go)), skipped?.item === came ? undefined : skipped);
  };
}

export const open = (state: string): Slot[] => SLOTS.filter((slot) => !pairSolved(state, slot));
/** The unsolved pairs that lie as asked, or all of them if none does. For the back slots: those that are open. */
export const wanted = (item: ItemId, state: string): Slot[] => {
  const slots = open(state);
  const same = slots.filter((slot) => (item === BACK_SLOTS ? isBack(slot, SOLVING_HOLD) : pairCaseOf(state, slot) === item.slice(4)));
  return same.length ? same : slots;
};
/** From a scrambled cube the cross comes first. Empty once it's done. */
const toCross = (state: string): string => (crossDone(state) ? '' : planCross(state).route.text);
const pairs: DirectCoach = {
  goal(item, start) {
    const kept = SLOTS.filter((slot) => pairSolved(start, slot));
    const slots = wanted(item, start);
    return (state) => crossDone(state) && kept.every((slot) => pairSolved(state, slot)) && slots.some((slot) => pairSolved(state, slot));
  },
  solutions: (item, state) => (crossDone(state)
    ? wanted(item, state).flatMap((slot) => waysToSolve(state, slot, SOLVING_HOLD)).map(({ turns }) => heldText(SOLVING_HOLD, turns)) : []),
  setups: (item, state) => {
    const cross = toCross(state);
    const { setup } = practicePair(applyTurns(state, cross), SOLVING_HOLD, { case: item.slice(4) }, Math.random);
    return [`${cross} ${setup!.turns}`.trim()];
  },
  start: (item) => practicePair(SOLVED, SOLVING_HOLD, { case: item.slice(4) }, Math.random).state,
};

/** A pair for one of the two slots at the back, however it lies, to put in from where the cube is held. */
const backSlot = () => shuffled(SLOTS.filter((slot) => isBack(slot, SOLVING_HOLD)), Math.random)[0];
const backPairs: DirectCoach = {
  goal: pairs.goal,
  solutions: (item, state) => (crossDone(state)
    ? wanted(item, state).flatMap((slot) => waysToSolve(state, slot, SOLVING_HOLD, 6, true)).map(({ turns }) => heldText(SOLVING_HOLD, turns)) : []),
  setups: (_, state) => {
    const cross = toCross(state);
    return [`${cross} ${practicePair(applyTurns(state, cross), SOLVING_HOLD, { slot: backSlot() }, Math.random).setup!.turns}`.trim()];
  },
  start: () => practicePair(SOLVED, SOLVING_HOLD, { slot: backSlot() }, Math.random).state,
};

const turnsIn = (item: ItemId) => Number(item.slice(6));
const crosses: DirectCoach = {
  goal: () => crossDone,
  solutions: (_, state) => {
    const { route, others } = planCross(state);
    return [route, ...others].map(({ held }) => held);
  },
  setups: (item, state) => [nextCross(state, { turns: turnsIn(item) }).text],
  start: (item) => nextCross(SOLVED, { turns: turnsIn(item) }).state,
};

const allPairs: DirectCoach = {
  goal: () => (state) => crossDone(state) && !open(state).length,
  solutions: () => [],
  setups: (_, state) => {
    const cross = toCross(state);
    const after = applyTurns(state, cross);
    // A scrambled cube has its pairs mixed already.
    if (cross && open(after).length === SLOTS.length) return [cross];
    return [`${cross} ${practiceAll(after, SOLVING_HOLD, true, Math.random).setup!.turns}`.trim()];
  },
  start: () => practiceAll(SOLVED, SOLVING_HOLD, true, Math.random).state,
};

const EASY_CROSS = 3;
const TRIES = 20;
/** An easy cross that leaves four pairs, so that the first of them ends the go. */
const firstPair: DirectCoach = {
  goal: () => (state) => crossDone(state) && open(state).length < SLOTS.length,
  solutions: () => [],
  setups(_, state) {
    if (!crossDone(state)) return [];
    for (let i = 0; i < TRIES; i++) {
      const mix = open(state).length < SLOTS.length || i ? practiceAll(state, SOLVING_HOLD, true, Math.random).setup!.turns : '';
      const { text, state: start } = nextCross(applyTurns(state, mix), { turns: EASY_CROSS });
      if (open(applyTurns(start, planCross(start).route.text)).length === SLOTS.length) return [`${mix} ${text}`.trim()];
    }
    return [];
  },
  start: (item) => applyTurns(SOLVED, firstPair.setups(item, SOLVED)[0]),
};

/** Teaches, sets up and judges one thing to practise. All but `goal` can be slow, so on screen `practiceCoach` asks the worker for those. */
export const coachFor = (item: ItemId, preferred: Preferred = {}): DirectCoach =>
  (bracketIn(item) ? parts(preferred) : firstLookOf(item) ? firstLooks(preferred) : isLastLayer(item) ? wholeCases(preferred) : item === LOOK_FIRST ? firstPair : item === LOOK_PAIRS ? allPairs : item === BACK_SLOTS ? backPairs : kindOf(item) === 'cross' ? crosses : pairs);

/** Of the 149 ways a pair can lie, all about as likely, how many are each case. Only two pieces in their own slot can't be turned with the top. */
const waysToLie = (id: string) => (/^in.*\/in/.test(id) ? 1 : 4) / 149;
/** One cube with this pair to do. Always the same one. */
export const exampleOf = (item: ItemId): { state: string; slot: Slot } => practicePair(SOLVED, SOLVING_HOLD, { case: item.slice(4), slot: SLOTS[0] }, () => 0);
/** Turns the easiest way takes there. */
function leastTurns(item: ItemId): number {
  const { state, slot } = exampleOf(item);
  return waysToSolve(state, slot, SOLVING_HOLD, 1)[0].count;
}
/** One pair in four has a piece in another slot, which is none of the cases. */
const PAIRS_WITH_A_CASE = 3;

/**
 * Everything there is to learn, in learning order: the 2-look last layer, then the other PLLs and
 * OLLs taking turns with the pairs.
 */
export function catalogue(): CatalogueItem[] {
  const share = new Map<CaseId, number>(CASES.map(({ id, chance, outOf }) => [id, chance / outOf]));
  const inTwoLooks = new Map<CaseId, number>();
  const names = new Map<CaseId, string>();
  for (const one of CASES) {
    for (const { id } of twoLook(readyState(one))) {
      inTwoLooks.set(lookCase(id), (inTwoLooks.get(lookCase(id)) ?? 0) + share.get(one.id)!);
      names.set(lookCase(id), nameOf(id));
    }
  }
  const lastLayerItems = learningOrder([]).map(({ id }): CatalogueItem => {
    const one = caseOf(id);
    const { step } = one;
    const [twin] = twins(one);
    return {
      id: itemOf(step, id), name: names.get(id) ?? one.name, share: inTwoLooks.get(id) ?? share.get(id)!,
      ...(TWO_LOOK_OLL.includes(id) && { looks: 2 }), ...(twin && { twin: itemOf(step, twin) }),
    };
  });
  const pairItems = pairCases().toSorted((a, b) => a.level - b.level || waysToLie(b.id) - waysToLie(a.id))
    .map(({ id }): CatalogueItem => ({ id: itemOf('f2l', id), name: '', share: PAIRS_WITH_A_CASE * waysToLie(id), looks: 4, turns: leastTurns(itemOf('f2l', id)) }));
  const first = lastLayerItems.filter(({ id }) => inTwoLooks.has(caseIn(id)));
  const rest = lastLayerItems.filter((item) => !first.includes(item));
  return [...first, ...rest.flatMap((item, i) => [item, ...pairItems.slice(i, i + 1)])];
}
