import { type Turn, SOLVED, applyTurn, applyTurns, formatTurn, formatTurns, invertTurns, parseTurns, toPieces } from '../src/cube/state';
import { type Hold, SOLVING_HOLD, algTurns, rotateHold } from '../src/cube/hold';
import {
  type Attempt, type CatalogueItem, type Coach, type ItemId, type Mode, type NextTask, type SolveReport, type StepReport, type Task,
  Drill, algCoach,
} from '../src/training';

/** Real algorithms, held with white underneath. A few have a second one, to check that any counts. */
export const PLL: Record<string, readonly string[]> = {
  Aa: ["x R' U R' D2 R U' R' D2 R2 x'"], Ab: ["x R2 D2 R U R' D2 R U' R x'"],
  E: ["x' R U' R' D R U R' D' R U R' D R U' R' D' x"], F: ["R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
  Ga: ["R2 U R' U R' U' R U' R2 U' D R' U R D'"], Gb: ["R' U' R U D' R2 U R' U R U' R U' R2 D"],
  Gc: ["R2 U' R U' R U R' U R2 U D' R U' R' D"], Gd: ["R U R' U' D R2 U' R U' R' U R' U R2 D'"],
  H: ['M2 U M2 U2 M2 U M2'], Ja: ["x R2 F R F' R U2 r' U r U2 x'"], Jb: ["R U R' F' R U R' U' R' F R2 U' R'"],
  Na: ["R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"], Nb: ["R' U R U' R' F' U' F R U R' F R' F' R U' R"],
  Ra: ["R U' R' U' R U R D R' U' R D' R' U2 R'"], Rb: ["R2 F R U R U' R' F' R U2 R' U2 R"],
  T: ["R U R' U' R' F R2 U' R' U' R U R' F'"],
  Ua: ["R2 U' R' U' R U R U R U' R", "M2 U M U2 M' U M2"], Ub: ["R' U R' U' R' U' R' U R U R2", "M2 U' M U2 M' U' M2"],
  V: ["R' U R' U' y R' F' R2 U' R' U R' F R F"], Y: ["F R U' R' U' R U R' F' R U R' U' R' F R F'"],
  Z: ["M' U M2 U M2 U M' U2 M2"],
};
export const OLL: Record<string, readonly string[]> = {
  27: ["R U R' U R U2 R'"], 26: ["R U2 R' U' R U' R'", "R' U' R U' R' U2 R"], 45: ["F R U R' U' F'"], 33: ["R U R' U' R' F R F'"],
  21: ["R U R' U R U' R' U R U2 R'"], 22: ["R U2 R2 U' R2 U' R2 U2 R"], 23: ["R2 D R' U2 R D' R' U2 R'"],
  24: ["r U R' U' r' F R F'"], 25: ["F' r U R' U' r' F R"], 44: ["f R U R' U' f'"], 10: ["R U R' U R' F R F' R U2 R'"],
};
export const TWINS: Record<string, string> = { Ua: 'Ub', Ub: 'Ua', Ja: 'Jb', Jb: 'Ja', Aa: 'Ab', Ab: 'Aa' };

export const run = (state: string, alg: string, hold: Hold = SOLVING_HOLD): string => algTurns(alg, hold).reduce(applyTurn, state);
export const TOPS = ['', 'U', 'U2', "U'"];
export const SIDES = [SOLVING_HOLD, ...([1, 2, 3] as const).map((q) => rotateHold(SOLVING_HOLD, 'y', q))];

/** White cross and all four pairs home; and also yellow all facing up. Read from the pieces, in cube names. */
export const pairsDone = (state: string): boolean => {
  const { cp, co, ep, eo } = toPieces(state);
  return [0, 1, 2, 3].every((i) => cp[i] === i && !co[i]) && [0, 1, 2, 3, 8, 9, 10, 11].every((i) => ep[i] === i && !eo[i]);
};
export const yellowUp = (state: string): boolean => pairsDone(state) && [...state.slice(27, 36)].every((c) => c === 'D');
export const solvedButTop = (state: string): boolean => TOPS.some((top) => run(state, top) === SOLVED);

const nameOf = (item: ItemId) => item.slice(4);
export const lastLayer = algCoach({
  algs: (item) => (item.startsWith('pll') ? PLL : OLL)[nameOf(item)],
  goal: (item) => (item.startsWith('pll') ? solvedButTop : yellowUp),
  over: pairsDone,
  twin: (item) => (item.startsWith('pll') && TWINS[nameOf(item)] ? `pll:${TWINS[nameOf(item)]}` : null),
  angle: (item) => (item === 'pll:T' ? 'Matching corners go on your left.' : ''),
});

/** The last layer, always set up with the same turns (held names) instead of from any side. */
export const alwaysFrom = (setup: string): Coach => ({ ...lastLayer, setups: () => [formatTurns(algTurns(setup, SOLVING_HOLD))] });
/** The turns that undo an algorithm, in held names, for algorithms without slices or turns of the whole cube. */
export const undoing = (alg: string): string => invertTurns(alg);

/** A half turn arrives from the cube as two quarter turns. */
const quarterTurns = (turns: readonly Turn[]): Turn[] =>
  turns.flatMap(({ face, quarters }) => (quarters === 2 ? [{ face, quarters: 1 }, { face, quarters: 1 }] : [{ face, quarters }]) as Turn[]);

/** A cube, a pair of hands and a clock. */
export class Bench {
  time = 0;
  saved: Attempt[] = [];
  /** Every turn since the cube was solved, and how often a way back from anywhere was asked for. */
  history = '';
  paths = 0;
  readonly drill: Drill;
  /** Stands in for the real path finder, which takes seconds to start: back through every turn, then on. */
  path = async (from: string, to: string): Promise<string> => {
    const onwards = (await this.coach.setups(this.drill.task!.item, SOLVED)).find((turns) => applyTurns(SOLVED, turns) === to);
    const way = `${invertTurns(this.history)} ${onwards}`;
    if (applyTurns(from, way) !== to) throw new Error('Asked for a way from somewhere else');
    return way;
  };

  constructor(next: NextTask, public state = SOLVED, private readonly coach: Coach = lastLayer, startAt = Date.parse('2026-06-01T18:00:00')) {
    let x = 3;
    this.drill = new Drill({
      coach: () => coach,
      next,
      path: (from, to) => { this.paths++; return this.path(from, to); },
      save: (attempt) => this.saved.push(attempt),
      changed: () => {},
      now: () => this.time,
      today: () => new Date(startAt + this.time),
      random: () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647,
    });
  }

  async connect(): Promise<void> { this.drill.cubeState(this.state); await settle(); }

  /** The cube is solved, or the app is told it is. */
  async isSolved(): Promise<void> {
    this.state = SOLVED;
    this.history = '';
    await this.connect();
  }

  /** Time passes, and the drill is woken when it asked to be. */
  async wait(ms: number): Promise<void> {
    const until = this.time + ms;
    for (;;) {
      const { wakeAt } = this.drill;
      if (wakeAt === null || wakeAt > until) break;
      this.time = Math.max(this.time, wakeAt);
      this.drill.tick();
      await settle();
    }
    this.time = until;
  }

  /** Turns in cube names, each quarter of a half turn on its own, `gap` apart. */
  async turn(turns: readonly Turn[], gap = 150): Promise<void> {
    for (const quarter of quarterTurns(turns)) {
      await this.wait(gap);
      this.state = applyTurn(this.state, quarter);
      const turn = formatTurn(quarter);
      this.history += ` ${turn}`;
      this.drill.cubeTurn({ turn, state: this.state, localTime: this.time, cubeTime: this.time });
      await settle();
    }
  }

  /** An algorithm as a person does it. */
  do(alg: string, gap = 150, hold: Hold = SOLVING_HOLD): Promise<void> { return this.turn(algTurns(alg, hold), gap); }

  /** Follows the turns on screen until the drill is ready. Returns them. */
  async setUp(): Promise<string> {
    await settle();
    await this.wait(1_600);
    const shown: Turn[] = [];
    while (this.drill.phase === 'setup') {
      const [next] = this.drill.guide.todo;
      shown.push({ face: next.face, quarters: next.quarters });
      await this.turn([next], 50);
    }
    return formatTurns(shown);
  }

  /** Does what the hint shows, to the end. */
  async followHints(gap = 150): Promise<void> {
    while (this.drill.hint.length) await this.turn([this.drill.hint[0]], gap);
  }
}

export const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** Solves whatever last-layer case is on the cube, as someone who knows it would. */
export function solution(state: string, algs: readonly string[], done: (state: string) => boolean): Turn[] {
  for (const top of TOPS) for (const hold of SIDES) for (const alg of algs) {
    const turns = [...algTurns(top, SOLVING_HOLD), ...algTurns(alg, hold)];
    if (done(turns.reduce(applyTurn, state))) return turns;
  }
  throw new Error('No way from here');
}

/** Hands out these tasks, one after the other. */
export const queue = (...tasks: readonly (readonly [string, Mode])[]): NextTask => {
  const left = tasks.map(([item, mode]) => ({ item, mode }) as Task);
  return () => left.shift() ?? null;
};

/** Six in the evening, some days after 1 June 2026. */
export const at = (day: number, minute = 0): string => new Date(2026, 5, 1 + day, 18, minute).toISOString();

/** A go that went well, unless `more` says otherwise. */
export const go = (item: ItemId, day: number, minute = 0, more: Partial<Attempt> = {}): Attempt => ({
  item, at: at(day, minute), source: 'drill', mode: 'test', ok: true, helped: false,
  firstMs: 900, seeMs: 1_500, turnMs: 2_500, turns: 14, slips: 0, pauses: 0, ...more,
});

/** Learned properly: three in a row, then right on days 1 and 3 after it. */
export const learned = (item: ItemId, day: number): Attempt[] => [
  go(item, day, 0, { mode: 'learn', helped: true }), go(item, day, 1), go(item, day, 2), go(item, day, 3), go(item, day + 1), go(item, day + 3),
];

export const CATALOGUE: readonly CatalogueItem[] = [
  { id: 'pll:T', name: 'T', share: 1 / 18 },
  { id: 'pll:Ja', name: 'Ja', share: 1 / 18, twin: 'pll:Jb' }, { id: 'pll:Jb', name: 'Jb', share: 1 / 18, twin: 'pll:Ja' },
  { id: 'pll:H', name: 'H', share: 1 / 72 }, { id: 'oll:27', name: '27', share: 1 / 54 },
];

/** A made-up solve: the cross, looking and turning for each pair, OLL and PLL, in seconds. */
export const solve = (id: number, day: number, cross: number, see: number[], turn: number[], oll: number, pll: number): SolveReport => {
  let end = 0;
  const step = (name: StepReport['step'], seeing: number, turning: number, turns: number): StepReport =>
    ({ step: name, end: Math.round((end += seeing + turning) * 1000), seeing: seeing * 1000, turning: turning * 1000, turns });
  const steps = [step('cross', 0, cross, 8), ...see.map((s, i) => step('pair', s, turn[i], 9)), step('oll', oll / 3, (oll * 2) / 3, 10), step('pll', pll / 3, (pll * 2) / 3, 14)];
  return { id: `${id}`, at: at(day, id), time: Math.round(end * 1000), steps };
};
/** Solves of about 48 seconds that lose the most time finding the first pair. */
export const usual = (day: number, count = 5): SolveReport[] =>
  Array.from({ length: count }, (_, i) => solve(i, day, 7, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 6.5, 8));
