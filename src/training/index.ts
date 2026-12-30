/**
 * What to practise next, and running it. Plain logic: no screen, no storage of its own.
 *
 * 1. `PracticeLog` keeps every go; `skillsOf` works out what's new, solid, slow or forgotten.
 * 2. `planSession` picks today's parts. Ask again before each one, and run the first of the answer.
 * 3. `tasksFor` turns a part into goes, and `Drill` runs them on the cube, with a `Coach` for each
 *    step. `Quiz` runs the one part that's only on screen, `look:quiz`.
 */
export type {
  Attempt, CatalogueItem, Coach, Goal, ItemId, Kind, Mistake, Mode, NextTask, Notes, SolveReport, Step, StepReport, Task,
} from './types';
export { isLastLayer, kindOf } from './types';
export { type AlgCases, algCoach } from './coach';
export { type DrillOptions, type DrillPhase, Drill, type Made } from './drill';
export { Follower, type ShownWay } from './follow';
export { type Skill, type SkillState, IN_A_ROW, fromSolves, isClean, isKnown, isSolid, skillOf, skillsOf } from './skill';
export { type Focus, type FocusFacts, type Trouble, focusOn, focusRun, forOneRun, isWithin, streak } from './focus';
export { type CaseRecord, STANDINGS, type Standing, isMastered, recordsOf } from './record';
export { type Part, type PracticeSet, PracticeLog } from './log';
export { type SessionInput, type SessionPart, SESSION_MINUTES, newItem, planSession } from './session';
export { LOOK_FIRST, LOOK_PAIRS, LOOK_QUIZ } from './weak';
export { type BlockFacts, type WeakFacts, NEW_GOES, crosses, mixed, newCase, reviews, tasksFor, toTheBeat, weakCases } from './blocks';
export { type Spot, type WeakSpot, itemTarget, median, nextTarget, stepTarget, weakSpots } from './targets';
export { type Aim, type Pace, learning, learningText, loadAims, pace, paceText, saveAim, weeksText } from './goals';
export { type Run, Race, gapText, rival, runOf } from './race';
export { firstTempo, missedBeats, nextTempo, tempoNow, wasTooFast } from './lookahead';
export {
  type Piece, type Question, type QuizOptions, type QuizSource, Quiz, ask, movedTo, pieceName, pieceText, placeText, turnsAhead, whereIs,
} from './quiz';
export { CROSS_LEVELS, type CrossLevel, crossLevel, crossTask } from './crosses';
export { dayOf, practiceDays, practiceDaysText } from './days';
export { howTo } from './say';
export { type UsualWay, usualWay } from './usual';
