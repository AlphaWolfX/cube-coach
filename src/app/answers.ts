import type { Ask } from '../background';
import { crossAgain, planCross, prepareCross } from '../cross';
import { SOLVING_HOLD, type Hold } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { type PairWish, chooseNext, practiceAll, practicePair } from '../f2l';
import { learningOrder, recognise } from '../lastlayer';
import { stepChart } from '../progress';
import { reviewSolve, summarise } from '../review';
import type { ItemId } from '../training';
import { type Preferred, catalogue, coachFor, quizCubes } from './coaches';
import { lessonsOf } from './lessons';
import { overview } from './overview';
import { readSolveFile } from './reading';
import { planFor, storyOf } from './walks';

/**
 * Everything that can take more than a moment, answered by a worker: `await app.ask('planCross', state)`.
 * What goes in and what comes out is plain data. `random` can't be passed in, so it's left out here.
 */
export const answers = {
  planCross, chooseNext,
  crossAgain: (state: string, earlier: string, hold?: Hold) => crossAgain(state, earlier, { hold }),
  practicePair: (state: string, wish: PairWish = {}, hold = SOLVING_HOLD) => practicePair(state, hold, wish, Math.random),

  reviewSolve, summarise, lessonsOf, planFor, storyOf,

  overview, stepChart, readSolveFile,

  catalogue, quizCubes,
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
