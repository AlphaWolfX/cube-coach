import { type Hold, OPPOSITE, SOLVING_HOLD, heldText } from '../cube/hold';
import { type Face, type Turn, applyTurn, invertTurn } from '../cube/state';
import { easiestRoute } from './coach';
import { CROSS_COUNT, crossDistance, solvedDistances } from './distance';
import {
  type Code, type Cross, TURNS, codeOf, codesText, faceOf, readCross, sameCross, turnAll, turnCross,
} from './edges';
import type { IdeaKind } from './ideas';
import { canFollow } from './routes';

/** Turns to do on the cube as it is, to get the next cross to practise. Nothing has to be solved first. */
export interface Setup {
  /** In cube names. */
  turns: Turn[];
  text: string;
  /** The same turns as named while holding the cube. */
  held: string;
  /** The cube afterwards. */
  state: string;
  /** The fewest turns that finish the cross then. */
  best: number;
  /** The idea that was asked for, if the easiest route uses it. Null if none was, or if no such cross turned up. */
  idea: PracticeIdea | null;
}

/** Ideas that turn up often enough to practise on purpose. The others are in fewer than one cross in 50. */
export const PRACTICE_IDEAS = ['chain', 'swap', 'park', 'relative', 'double', 'two', 'flip', 'gap'] as const satisfies readonly IdeaKind[];
export type PracticeIdea = (typeof PRACTICE_IDEAS)[number];

export interface PracticeOptions {
  /** The fewest turns the cross should need, 1 to 8. Left out, any cross is as likely as in a real scramble. */
  turns?: number;
  /**
   * An idea its easiest route should use. Some need more turns than others, so
   * check `idea` in the answer. Looking for one can take hundreds of
   * milliseconds at seven turns, so ask for it in a worker.
   */
  idea?: PracticeIdea;
  hold?: Hold;
  /** From 0 up to 1. */
  random?: () => number;
}

/** Setups are at least this long, and longer than the best way back, so they don't give the answer away. */
const SHORTEST = 7;
const LONGEST = 10;
const HIDDEN_TURNS = 2;
const IDEA_TRIES = 60;
/** Random starts to try before giving up on a setup that leaves the back alone, or on its length. */
const PATIENCE = 5000;

/** The next cross to practise, a few turns from the cube as it is. */
export function nextCross(state: string, { turns, idea, hold = SOLVING_HOLD, random = Math.random }: PracticeOptions = {}): Setup {
  const all = solvedDistances();
  const now = readCross(state);
  const [from, to] = turns === undefined ? [1, CROSS_COUNT] : all.ring(Math.min(8, Math.max(1, Math.round(turns))));
  for (let tries = 1; ; tries++) {
    const goal = all.nth(from + Math.floor(random() * (to - from)));
    if (sameCross(goal, now)) continue;
    const found = idea && easiestRoute(goal, hold).ideas.some(({ kind }) => kind === idea) ? idea : null;
    if (found || !idea || tries >= IDEA_TRIES) return { ...setupTo(state, goal, hold, random), idea: found };
  }
}

/** Turns that bring back the cross of an earlier cube, for another go at it. The other pieces can end up anywhere. */
export const crossAgain = (state: string, earlier: string, { hold = SOLVING_HOLD, random = Math.random }: Omit<PracticeOptions, 'turns' | 'idea'> = {}): Setup =>
  ({ ...setupTo(state, readCross(earlier), hold, random), idea: null });

function setupTo(state: string, goal: Cross, hold: Hold, random: () => number): Omit<Setup, 'idea'> {
  const start = readCross(state);
  const best = crossDistance(goal);
  const codes = sameCross(start, goal) ? [] : wander(start, goal, best + HIDDEN_TURNS, OPPOSITE[hold.front], random);
  const turns = codes.map((code) => TURNS[code]);
  const text = codesText(codes);
  return { turns, text, held: heldText(hold, text), state: turns.reduce(applyTurn, state), best };
}

const EVERY_TURN: readonly Code[] = TURNS.map((_, code) => code);

/** A random way from one cross to another, about as long as asked. */
function wander(start: Cross, goal: Cross, wanted: number, back: Face, random: () => number): Code[] {
  const comfortable = EVERY_TURN.filter((code) => faceOf(code) !== back);
  // Any cross is at most eight turns from any other, so some length always works.
  for (let length = Math.min(LONGEST, Math.max(SHORTEST, wanted)); ; length++) {
    for (const codes of [comfortable, EVERY_TURN]) {
      const endings = endingsAt(goal, codes);
      for (let tries = 0; tries < PATIENCE; tries++) {
        const route = randomWalk(start, length - ENDING, codes, random);
        const ending = endings.get(turnAll(start, route).join());
        if (ending && canFollow(route.at(-1), ending[0])) return [...route, ...ending];
      }
    }
  }
}

function randomWalk(start: Cross, length: number, codes: readonly Code[], random: () => number): Code[] {
  const route: Code[] = [];
  let cross = start;
  while (route.length < length) {
    const code = codes[Math.floor(random() * codes.length)];
    const next = turnCross(cross, code);
    if (!canFollow(route.at(-1), code) || sameCross(next, cross)) continue;
    route.push(code);
    cross = next;
  }
  return route;
}

/** Turns left for a random walk to find: about one cross in 150 is this far from the goal. */
const ENDING = 3;

/** The last three turns from every cross that needs exactly that many to reach the goal. */
function endingsAt(goal: Cross, codes: readonly Code[]): Map<string, Code[]> {
  const seen = new Set([goal.join()]);
  let ring: { cross: Cross; ending: Code[] }[] = [{ cross: goal, ending: [] }];
  for (let turns = 0; turns < ENDING; turns++) {
    const further: typeof ring = [];
    for (const { cross, ending } of ring) {
      for (const code of codes) {
        const before = turnCross(cross, codeOf(invertTurn(TURNS[code])));
        if (seen.has(before.join())) continue;
        seen.add(before.join());
        further.push({ cross: before, ending: [code, ...ending] });
      }
    }
    ring = further;
  }
  return new Map(ring.map(({ cross, ending }) => [cross.join(), ending]));
}
