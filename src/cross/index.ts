/**
 * The cross coach: how to do a white cross, why, and what an attempt missed.
 *
 * States are 54 letters and turns are in cube names, as everywhere; anything
 * called `held` is named for the hold it was asked for. All answers are plain
 * data, so all of this can run in a worker.
 */
export { type CrossPlan, type Hint, type Route, type TurnHint, type TurnJob, crossHints, crossRoutes, planCross, restText, turnHints } from './coach';
export { crossTurnsLeft, prepareCross } from './distance';
export { CROSS_EDGES, type CrossEdge } from './edges';
export { IDEA_KINDS, type Idea, type IdeaKind } from './ideas';
export { mergedText } from './merge';
export { type Pair, type PairSpots, type PieceSpot, pairAfter, routesForPair } from './pairs';
export { PRACTICE_IDEAS, type PracticeIdea, type PracticeOptions, type Setup, crossAgain, nextCross } from './practice';
export { type Better, type CrossReview, type Reason, type ReasonKind, type ReviewedTurn, reviewCross } from './review';
