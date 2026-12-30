/**
 * Looks back at a recorded solve: what each step took, the one thing worth saying about it,
 * and how to play it again. `LiveSteps` follows a solve while it's happening.
 */
export { type MetCase, pairSlot } from './cases';
export { type Slot, SLOTS, pairName, slotFaces } from './facts';
export { type Holds, type Rotation, holdAt, poseOf } from './holds';
export { type LiveStep, LiveSteps } from './live';
export type { Move } from './moves';
export { type Frame, type Replay, advance, frameAt, makeReplay, moveStart, nextStep, nextTurn, previousStep, previousTurn } from './replay';
export {
  type Earlier, REVIEW_VERSION, type Review, type ReviewedMove, type StepReview, type StepSummary, type StepTotals, type Stretch, reviewSolve, summarise,
} from './review';
export { type Span, type StepKind, stretchesOf } from './split';
export type { Destination, Finding, Takeaway, Topic } from './takeaway';
export { type Against, against, targetFor } from './targets';
export { holdRotation } from './tilt';
export type { Pause, Timing } from './timing';
