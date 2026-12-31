/**
 * What to practise next, and running it. Plain logic: no screen, no storage of its own.
 *
 * 1. `PracticeLog` keeps every go; `skillsOf` works out what's new, solid, slow or forgotten.
 * 2. `planSession` picks today's parts. Ask again before each one, and run the first of the answer.
 * 3. `tasksFor` turns a part into goes, and `Drill` runs them on the cube, with a `Coach` for each
 *    step.
 */
export type {
  Attempt, CatalogueItem, Coach, Goal, ItemId, Kind, Mistake, Mode, NextTask, Notes, SolveReport, Step, StepReport, Task,
} from './types';
export { BACK_SLOTS, isLastLayer, kindOf } from './types';
export { type AlgCases, algCoach } from './coach';
export { type DrillOptions, type DrillPhase, Drill, type Made } from './drill';
export { Follower, type ShownWay } from './follow';
export { type Skill, type SkillState, IN_A_ROW, fromSolves, isClean, isKnown, isRight, isSolid, rightInARow, skillOf, skillsOf } from './skill';
export { type Focus, type FocusFacts, type Trouble, focusOn, focusRun, forOneRun, isWithin, streak } from './focus';
export { type CaseRecord, STANDINGS, type Standing, isMastered, recordsOf } from './record';
export { type Part, type PracticeSet, PracticeLog } from './log';
export { type SessionInput, type SessionPart, SESSION_MINUTES, howOften, newItem, planSession, sessionLine, waiting } from './session';
export { LOOK_AHEAD, LOOK_FIRST, LOOK_PAIRS } from './weak';
export { type BlockFacts, type WeakFacts, NEW_GOES, crosses, mixed, newCase, reviews, tasksFor, toTheBeat, weakCases } from './blocks';
export { type Spot, type WeakSpot, itemTarget, median, nextTarget, stepTarget, weakSpots } from './targets';
export { type Aim, type Pace, learning, learningText, loadAims, pace, paceText, saveAim, weeksText } from './goals';
export { type Run, Race, gapText, rival, runOf } from './race';
export { type PaceNext, type PairStop, firstTempo, missedBeats, nextTempo, paceFor, pairStops, tempoNow } from './lookahead';
export { CROSS_LEVELS, type CrossLevel, crossLevel, crossTask } from './crosses';
export { dayOf, practiceDays, practiceDaysText } from './days';
export { type WeekChoice, type WeekFocus, chooseWeek, weekFocus, weekOf, weekWords } from './week';
export { howTo } from './say';
export { type UsualWay, usualWay } from './usual';
export { type Easier, type PathFacts, type PathStep, FULL_OLL_UNDER_MS, fullOllWaits, heldBack, nowOn, pathOf } from './path';
