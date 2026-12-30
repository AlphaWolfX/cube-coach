import { vi } from 'vitest';
import { crossTurnsLeft, mergedText } from '../src/cross';
import { FACES, type Face, SOLVED, type Turn, applyTurn, applyTurns, formatTurn, formatTurns, invertTurn, invertTurns, isSolved, parseTurns } from '../src/cube/state';
import { type Random, seeded, solution } from '../src/review/synthetic';
import { HOLDS, SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { type Phase, SolveFlow } from '../src/solve/flow';
import type { Side } from '../src/solve/own';
import type { Recording, Solve } from '../src/solve/solve';

/** Made-up people with a pretend cube, to see how often the app takes what they do for something else. */
const TURNS: readonly Turn[] = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters) => ({ face, quarters })));
export const pick = <T>(list: readonly T[], random: Random): T => list[Math.floor(random() * list.length)];
export const between = (low: number, high: number, random: Random): number => low + (high - low) * random();
const bell = (random: Random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
/** Mostly about `middle`, now and then a lot longer. */
const about = (middle: number, random: Random) => middle * Math.exp(0.35 * bell(random));

export function randomTurns(count: number, random: Random): Turn[] {
  const turns: Turn[] = [];
  while (turns.length < count) {
    const turn = pick(TURNS, random);
    if (turn.face !== turns.at(-1)?.face) turns.push(turn);
  }
  return turns;
}
/** Turns that lead to a cube. */
export const scrambled = (random: Random): string => formatTurns(randomTurns(25, random));

/** The cross as most people do it: not every turn helps. */
export function crossOf(state: string, random: Random, good = 0.65): Turn[] {
  const turns: Turn[] = [];
  for (let left = crossTurnsLeft(state); left; left = crossTurnsLeft(state)) {
    const roll = random();
    const wanted = roll < good ? -1 : roll < good + (1 - good) * 0.7 ? 0 : 1;
    const choices = TURNS.filter((turn) => turn.face !== turns.at(-1)?.face && Math.sign(crossTurnsLeft(applyTurn(state, turn)) - left) === wanted);
    if (!choices.length) continue;
    turns.push(pick(choices, random));
    state = applyTurn(state, turns.at(-1)!);
  }
  return turns;
}

export type Gyro = 'none' | 'sure' | 'unsure';

export class Stage {
  state: string;
  /** Yellow, for as long as they hold it, unless they scramble the usual way. */
  up: Face = 'D';
  readonly saved: { solve: Solve; recording: Recording }[] = [];
  readonly seen: { at: number; phase: Phase; target: string }[] = [];
  readonly flow: SolveFlow;
  kept: Solve | null = null;
  /** How each cube came about. Finding short ways would take most of the time. */
  private readonly ways = new Map([[SOLVED, '']]);

  /** `way`: the turns that were done before the cube connected. */
  constructor(private way: string, readonly random: Random, scramble: string, readonly gyro: Gyro = 'none', inspection = false) {
    this.state = applyTurns(SOLVED, way);
    this.ways.set(this.state, way).set(applyTurns(SOLVED, scramble), scramble);
    this.flow = new SolveFlow({
      scrambler: {
        scramble: async () => scramble,
        path: async (from, to) => mergedText(parseTurns(`${invertTurns(this.ways.get(from)!)} ${this.ways.get(to)!}`)),
      },
      save: (solve, recording) => { this.saved.push({ solve, recording }); },
      keep: (entry) => { this.kept = entry?.solve ?? null; },
      changed: () => {
        const { phase, target } = this.flow;
        const last = this.seen.at(-1);
        if (last?.phase !== phase || (phase === 'solving' && last.target !== target)) this.seen.push({ at: performance.now(), phase, target });
      },
      side: (): Side | null => (gyro === 'none' ? null : { up: this.up, sure: gyro === 'sure' }),
      inspection: () => inspection,
    });
  }

  async begin(): Promise<void> {
    this.flow.cubeState(this.state, 'Made up');
    await this.wait(1);
  }
  async wait(ms: number): Promise<void> { await vi.advanceTimersByTimeAsync(ms); }

  /** Turned over so that this side is up. */
  hold(up: Face): void {
    this.up = up;
    if (this.gyro !== 'none') this.flow.cubeTilt({ x: up === 'U' ? 0 : 1, y: 0, z: 0, w: up === 'U' ? 1 : 0 });
  }

  async turn(turn: Turn, gap: number): Promise<void> {
    const quarters = turn.quarters === 2 ? [1, 1] as const : [turn.quarters];
    for (const [i, quarter] of quarters.entries()) {
      await this.wait(i ? between(80, 170, this.random) : gap);
      const one = { face: turn.face, quarters: quarter } as Turn;
      this.state = applyTurn(this.state, one);
      this.way = isSolved(this.state) ? '' : `${this.way} ${formatTurn(one)}`;
      this.ways.set(this.state, this.way);
      const now = performance.now();
      this.flow.cubeTurn({ turn: formatTurn(one), state: this.state, localTime: now, cubeTime: now });
    }
  }
}

export interface Scrambling { turns: number; pace?: number; pauses?: number }
/** Scrambles it by themselves. */
export async function scramble(stage: Stage, { turns, pace = 350, pauses = 0 }: Scrambling): Promise<void> {
  const { random } = stage;
  const stops = new Set(Array.from({ length: pauses }, () => 1 + Math.floor(random() * (turns - 2))));
  for (const [i, turn] of randomTurns(turns, random).entries()) await stage.turn(turn, about(pace, random) + (stops.has(i) ? between(1_000, 8_000, random) : 0));
}

export interface Solving { look?: number; good?: number; stuck?: number; whole?: boolean; pace?: number }
/** Looks at it, turns it over and solves it. Returns where it began, and when. */
export async function solve(stage: Stage, { look = 6_000, good = 0.65, stuck = 0.12, whole = false, pace = 480 }: Solving = {}): Promise<{ start: string; at: number }> {
  const { random } = stage;
  const over = between(200, Math.max(300, look - 400), random);
  await stage.wait(over);
  if (stage.up !== 'D') stage.hold('D');
  const start = stage.state;
  let at = 0;
  const go = async (turns: readonly Turn[], first: number) => {
    for (const [i, turn] of turns.entries()) {
      const wait = i ? about(pace, random) + (random() < stuck ? between(800, 5_000, random) : 0) : first;
      if (!at) { await stage.wait(wait); at = performance.now(); }
      await stage.turn(turn, at === performance.now() ? 0 : wait);
    }
  };
  await go(crossOf(start, random, good), look - over);
  const parts = solution(stage.state, random);
  let hold = SOLVING_HOLD;
  for (const { alg } of whole ? parts : []) {
    const { readAlg } = await import('../src/cube/hold');
    const steps = readAlg(alg, hold);
    await go(steps.flatMap(({ turns }) => turns), between(600, 4_000, random));
    hold = steps.at(-1)?.hold ?? hold;
  }
  return { start, at };
}

export interface Following { slips: number; readsOn?: number }
/** Follows the turns on screen with a few slips, and reads on for a moment before seeing red. */
export async function follow(stage: Stage, { slips, readsOn = 2 }: Following): Promise<void> {
  const { random, flow } = stage;
  const at = new Set(Array.from({ length: slips }, () => Math.floor(random() * 18)));
  const pace = between(350, 900, random);
  for (let i = 0; flow.phase === 'scrambling' && i < 200; i++) {
    const next = flow.guide.todo[0];
    if (!at.delete(i) || next.step === null) { await stage.turn(next, about(pace, random)); continue; }
    const asked = flow.guide.todo.slice();
    const roll = random();
    const first: Turn[] = roll < 0.4 ? [invertTurn(next.quarters === 2 ? { ...next, quarters: 1 } : next)]
      : roll < 0.75 ? [{ face: pick(FACES.filter((face) => face !== next.face), random), quarters: next.quarters }] : [];
    const more = Math.floor(random() * (readsOn + 1)) + (first.length ? 0 : 1);
    for (const turn of [...first, ...asked.slice(1, 1 + more)]) if (flow.phase === 'scrambling') await stage.turn(turn, about(pace, random));
    await stage.wait(between(300, 2_500, random));
  }
}

export { HOLDS, algTurns, applyTurns, formatTurns, parseTurns, seeded };
