/**
 * What to practise next, and running it. Plain logic: no screen, no storage of its own.
 *
 * 1. `PracticeLog` keeps every go; `skillsOf` works out what's new, solid, slow or forgotten.
 * 2. `planSession` picks today's parts; `tasksFor` turns one part into goes.
 * 3. `Drill` runs the goes on the cube, with a `Coach` for each step.
 */
export type {
  Attempt, CatalogueItem, Coach, Goal, ItemId, Kind, Mistake, Mode, NextTask, Notes, SolveReport, Step, StepReport, Task,
} from './types';
export { isLastLayer, kindOf } from './types';
export { type AlgCases, algCoach } from './coach';
export { type DrillOptions, type DrillPhase, Drill } from './drill';
export { type Skill, type SkillState, fromSolves, skillOf, skillsOf } from './skill';
export { type Part, type PracticeSet, PracticeLog } from './log';
export { type SessionInput, type SessionPart, LOOK_AHEAD, SESSION_MINUTES, newItem, planSession } from './session';
export { type BlockFacts, blindCrosses, newCase, reviews, tasksFor, toTheBeat } from './blocks';
export { type Spot, type WeakSpot, SHARES, itemTarget, nextTarget, weakSpots } from './targets';
export { type Aim, type Pace, learning, learningText, loadAims, pace, paceText, saveAim, wayTo } from './goals';
export { type Run, Race, gapText, rival, runOf } from './race';
export { firstTempo, missedBeats, nextTempo, tempoNow } from './lookahead';
export { type Piece, type Question, type QuizSource, ask, pieceText, placeText, questionText, turnsAhead, whereIs } from './quiz';
export { blindItem, blindLevel, wasPlanned } from './blind';
export { practiceDays, practiceDaysText } from './days';
export { ownWay } from './say';
