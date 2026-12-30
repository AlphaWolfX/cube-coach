import type { Ask } from '../background';
import { type PracticeOptions, crossAgain, crossRoutes, nextCross, planCross, prepareCross } from '../cross';
import { SOLVING_HOLD, type Hold } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { type PairWish, chooseNext, practiceAll, practicePair, rankPairs, reviewPair, waysToSolve, whereNext } from '../f2l';
import { type CaseId, type DrillOptions, drill, learningOrder, nextToLearn, recognise, reviewLastLayer, twoLook } from '../lastlayer';
import { stepChart } from '../progress';
import { reviewSolve, summarise } from '../review';
import type { ItemId } from '../training';
import { type Preferred, catalogue, coachFor, quizCubes } from './coaches';
import { lessonsOf } from './lessons';
import { overview } from './overview';
import { readSolveFile } from './reading';
import { crossPlan, crossStory, pairPlan, pairStory } from './walks';

/**
 * Everything that can take more than a moment, answered by a worker: `await app.ask('planCross', state)`.
 * What goes in and what comes out is plain data. `random` can't be passed in, so it's left out here.
 */
export const answers = {
  planCross, crossRoutes,
  nextCross: (state: string, options?: Omit<PracticeOptions, 'random'>) => nextCross(state, options),
  crossAgain: (state: string, earlier: string, hold?: Hold) => crossAgain(state, earlier, { hold }),

  waysToSolve, rankPairs, chooseNext, whereNext, reviewPair,
  practicePair: (state: string, wish: PairWish = {}, hold = SOLVING_HOLD) => practicePair(state, hold, wish, Math.random),
  practiceAll: (state: string, easy: boolean, hold = SOLVING_HOLD) => practiceAll(state, hold, easy, Math.random),

  recognise, twoLook, reviewLastLayer,
  learningOrder: (known?: readonly CaseId[]) => learningOrder(known),
  nextToLearn: (known: readonly CaseId[], learning?: ReadonlySet<CaseId>) => nextToLearn(known, learning),
  lastLayerDrill: (id: CaseId, options?: Omit<DrillOptions, 'random'>) => drill(id, options),

  reviewSolve, summarise, lessonsOf,

  crossPlan, crossStory, pairPlan, pairStory,

  overview, stepChart, readSolveFile,

  catalogue, quizCubes,
  solutions: (item: ItemId, state: string) => coachFor(item).solutions(item, state),
  setups: (item: ItemId, state: string, preferred?: Preferred) => coachFor(item, preferred).setups(item, state),
  start: (item: ItemId, preferred?: Preferred) => coachFor(item, preferred).start(item),
};

export type AskCoach = Ask<typeof answers>;

/** The first question of a kind needs tables that take a while to work out. In pieces, so that a real question never waits for all of them. */
export const warmUps: readonly (() => void)[] = [
  prepareCross,
  () => recognise(SOLVED),
  () => chooseNext(practiceAll(SOLVED, SOLVING_HOLD, true, Math.random).state, SOLVING_HOLD),
  learningOrder,
];
