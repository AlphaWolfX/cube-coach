/**
 * The pair coach: what to see, how to solve a pair and why it works, which one to do next,
 * what a solve could have done better, and what to practise.
 *
 * Turns are in cube names. Text called `held` is the same turns as named in the hold that
 * comes with it. Everything needs the white cross done and returns null, or nothing, when
 * it isn't, which includes every moment a slot is open.
 */
export { type Slot, SLOTS, crossDone, pairName } from './pieces';
export { type PairRead, type PairStatus, type PieceRead, isBack, pairSolved, readPairs, upright } from './read';
export type { Idea } from './explain';
export type { TurnLine } from './tell';
export { type PairGoal, pairGoals } from './goals';
export { recapOf } from './words';
export { type Rotation, type Step, type Way, waysToSolve } from './ways';
export { type Choice, type FirstChoice, type Reason, chooseNext, rankPairs } from './choose';
export { type NextLook, type NextPiece, whereNext } from './lookahead';
export { type Cost, type CostKind, EXTRA_TURNS, type PairAttempt, type PairReview, reviewPair } from './review';
export { ELSEWHERE, type Level, type PairCase, caseOf, pairCases } from './cases';
export { type OnePair, type PairPractice, type PairWish, practiceAll, practicePair } from './practice';
