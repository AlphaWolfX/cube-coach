import type { CubeMove } from '../bluetooth/session';
import { type Turn, SOLVED, formatTurns, parseTurn, parseTurns } from '../cube/state';
import { ScrambleGuide } from '../scramble/guide';
import type { Scrambler } from '../scramble/scrambler';
import { type TimedTurn, turnTimes } from '../solve/clock';
import { countTurns } from '../solve/solve';
import { LONG_SETUP, effort } from './coach';
import { dayOf } from './days';
import { Follower, type ShownWay } from './follow';
import { TOP, after, everyLine, works } from './lines';
import { missedBeats } from './lookahead';
import { type Route, add, back, join, routeOf, turnsOf } from './route';
import { remark } from './say';
import { type Attempt, type Coach, type Goal, type ItemId, type NextTask, type Task, isLastLayer } from './types';

/**
 * setup: follow `guide` to the next start. ready: the next turn starts the go. turning: it's running.
 * done: it's over, and the next one starts by itself. finished: nothing left to practise.
 */
export type DrillPhase = 'no-cube' | 'preparing' | 'setup' | 'ready' | 'turning' | 'done' | 'finished';

/** In `help` mode, turns appear after this long without one. Seeing a new case and recalling it takes a few seconds. */
export const HELP_MS = 5_000;
/** Once turning, a stop this long means the next turn is gone. */
const HELP_TURNING_MS = 3_000;
/** In a test, this long without a turn means the solver doesn't know. */
export const STUCK_MS = 10_000;
/** Planned turns come without long stops, so in a blind cross this is the end of the plan. */
const BLIND_MS = 3_000;
/** After a wrong turn in the last layer there's nothing to work out, so waiting is shorter. */
const LOST_MS = 5_000;
/** Stopping with the first two layers whole means the algorithm is finished, right or wrong. */
const OVER_MS = 1_500;
/** Time to line up the top, look at the result, or carry on turning, before the next set-up. */
export const SETTLE_MS = 1_500;
/** A stop this long while turning is worth noticing. */
const PAUSE_MS = 1_000;
/** Longer than this before the first turn, and the cube was put down. */
const AWAY_MS = 60_000;
const REROUTE_AFTER = 6;

/** What was done in one go: the cube it started from, every turn in cube names, and milliseconds from the first turn to each. */
export interface Made { start: string; turns: string; times: readonly number[] }

export interface DrillOptions {
  coach: (item: ItemId) => Coach;
  next: NextTask;
  /** While true, a finished go stays until `again` or `skip`. */
  stays?: () => boolean;
  path: Scrambler['path'];
  /** Must store the attempt before anything else happens to it. */
  save: (attempt: Attempt) => void;
  changed: () => void;
  /** Earlier goes at this item, oldest first, so a remark can mention a habit. */
  earlier?: (item: ItemId) => readonly Attempt[];
  now?: () => number;
  today?: () => Date;
  random?: () => number;
}

interface Done extends TimedTurn {
  turn: Turn;
  /** The step of the algorithm it came at. */
  due: Follower['due'];
}

/** Runs one go after another from what the cube reports. Knows nothing about the screen. */
export class Drill {
  phase: DrillPhase = 'no-cube';
  task: Task | null = null;
  /** The way to the next start, in cube names. */
  guide = new ScrambleGuide('');
  /** The last finished go, and one sentence about it, usually empty. Both stay until the next go ends. */
  last: Attempt | null = null;
  made: Made | null = null;
  remark = '';
  problem = '';
  readonly attempts: Attempt[] = [];

  /** The cube the current go starts from, once it's known how to get there. */
  target = SOLVED;

  private state = SOLVED;
  private asked = 0;
  private connected = false;
  /** Whether the current task has been turned at, and whether that go is over, so a new task is due. */
  private stage: 'waiting' | 'begun' | 'over' = 'over';
  /** The current task is another try, not one that `next` handed out. */
  private isRetry = false;
  /** Tasks put off to try the last one again. */
  private readonly later: Task[] = [];
  /** The last task that was turned at, finished or not, with the cube it started from. */
  private begun: (Task & { start: string }) | null = null;
  /** Doing the same turns again finishes the case, so that comes before the next set-up. */
  private repeat: { from: string; way: Route } | null = null;

  /** Where the cube was when it was last ready, and every turn since, including those after the go ended. */
  private start: string | null = null;
  private trail: Route = [];
  private goal: Goal = () => false;
  private follower: Follower | null = null;
  private turns: Done[] = [];
  private readyAt = 0;
  private lastAt = 0;
  /** Turns are being shown, and how often they had to be. */
  private helping = false;
  private helped = 0;
  /** They chose to be led through this one, so it says nothing about what they know. */
  private isLed = false;

  private readonly now: () => number;
  private readonly today: () => Date;
  private readonly random: () => number;

  constructor(private readonly options: DrillOptions) {
    this.now = options.now ?? (() => performance.now());
    this.today = options.today ?? (() => new Date());
    this.random = options.random ?? Math.random;
  }

  /** The cube on screen should be hidden. */
  get hidden(): boolean { return this.task?.mode === 'blind' && this.phase === 'turning'; }

  /** The turns that would finish this go, in cube names. After a wrong turn, the way back comes first. */
  get ahead(): Turn[] { return this.isRunning ? this.follower!.ahead : []; }

  /** Those of them to show now. */
  get hint(): Turn[] { return this.helping ? this.ahead : []; }

  /** The way those turns belong to. */
  get way(): ShownWay | null { return this.isRunning && this.helping ? this.follower!.way : null; }

  /** The hint starts by taking back a wrong turn. */
  get wrong(): boolean { return this.hint.length > 0 && this.follower!.isOff; }

  /** Milliseconds spent on this go so far. In the last layer, turning the top first is still looking. */
  get spent(): { seeing: number; turning: number } {
    if (!this.isRunning) return { seeing: this.last?.seeMs ?? 0, turning: this.last?.turnMs ?? 0 };
    const now = this.now();
    const seen = this.turns.find(({ turn }) => turn.face !== TOP || !isLastLayer(this.task!.item))?.arrived ?? now;
    return { seeing: seen - this.readyAt, turning: now - seen };
  }

  /** When `tick` has something to do, on the clock of `now`; null if only a turn can change anything. */
  get wakeAt(): number | null { return this.upcoming()?.at ?? null; }

  /** Call this at `wakeAt`. Calling it more often does no harm. */
  tick(): void {
    const next = this.upcoming();
    if (!next || this.now() < next.at) return;
    next.act();
    this.options.changed();
  }

  /**
   * The cube connected, its state had to be corrected, or it was marked as solved. If that isn't
   * where the turns led, nobody knows what was done, so a running go is dropped and set up again.
   */
  cubeState(state: string): void {
    const isNews = !this.connected || state !== this.state || this.problem !== '';
    this.connected = true;
    this.state = state;
    if (this.phase === 'finished' || !isNews) return;
    if (this.stage !== 'over') void this.prepare();
    // The cube only came back while they look at the last one.
    else if (this.last && this.options.stays?.()) this.phase = 'done';
    else this.advance();
    this.options.changed();
  }

  /** A go that loses its cube doesn't count. */
  cubeGone(): void {
    this.connected = false;
    this.asked++;
    if (this.phase !== 'finished') this.phase = 'no-cube';
    this.options.changed();
  }

  cubeTurn({ turn: text, state, localTime, cubeTime }: CubeMove): void {
    const turn = parseTurn(text);
    this.state = state;
    this.trail = add(this.trail, turn);
    this.lastAt = this.now();
    if (this.phase === 'setup') {
      this.guide.follow(turn);
      if (state === this.target) this.arrive();
      else if (this.guide.wrong >= REROUTE_AFTER) void this.prepare();
    } else if (this.isRunning) {
      if (this.phase === 'ready') {
        this.phase = 'turning';
        this.stage = 'begun';
        this.begun = { ...this.task!, start: this.start! };
      }
      const follower = this.follower!;
      this.turns.push({ turn, localTime, cubeTime, arrived: this.lastAt, due: follower.due });
      follower.follow(turn);
      // In help mode one turn may be all it takes. If not, the rest stay in view.
      if (this.task!.mode === 'help' && this.helped === 1 && !follower.isOff) this.helping = false;
      if (this.goal(state)) this.finish(true);
    }
    this.options.changed();
  }

  /**
   * Try the last one again, from the same start: the one that's being turned at, or else the last
   * one that was. Stopping in the middle counts as not knowing it.
   */
  again(): void {
    if (this.phase === 'turning' && this.task!.mode !== 'learn') this.finish(false);
    if (!this.begun) return;
    this.repeat = null;
    if (this.task && this.stage === 'waiting' && !this.isRetry) this.later.unshift(this.task);
    this.begin(this.begun, true);
    this.options.changed();
  }

  /** On to the next one. A go that's still running isn't kept. */
  skip(): void {
    this.repeat = null;
    const skipped = this.task && this.stage !== 'over' && !this.isRetry ? this.task : undefined;
    if (this.phase !== 'finished') this.advance(skipped);
    this.options.changed();
  }

  /** The solver asked to see the turns: because they're stuck, or, `led`, to be taken through it from the start. */
  show(led = false): void {
    if (!this.isRunning) return;
    this.isLed ||= led;
    if (!this.help()) this.finish(false);
    this.options.changed();
  }

  /** Only now do they begin to look: until then there was something to choose. */
  look(): void { if (this.phase === 'ready') this.readyAt = this.lastAt = this.now(); }

  private get isRunning(): boolean { return this.phase === 'ready' || this.phase === 'turning'; }

  private upcoming(): { at: number; act: () => void } | null {
    if (this.phase === 'done') return this.options.stays?.() ? null : { at: this.lastAt + SETTLE_MS, act: () => this.advance() };
    if (!this.isRunning || this.helping) return null;
    const { mode, item } = this.task!;
    const { knowsAWay, isOff } = this.follower!;
    const lastLayer = isLastLayer(item);
    const at = (wait: number) => this.lastAt + wait;
    const fail = () => this.finish(false);
    const helpOrFail = () => { if (!this.help()) fail(); };
    // Planning a blind cross has no limit here, and showing turns would spoil it.
    if (mode === 'blind') return this.phase === 'ready' ? null : { at: at(BLIND_MS), act: fail };
    // A cross or a pair can be worked out, however long it takes. There's a button for the turns.
    if (!lastLayer && (!knowsAWay || mode === 'test')) return null;
    if (mode === 'help') return { at: at(this.phase === 'ready' ? HELP_MS : HELP_TURNING_MS), act: helpOrFail };
    if (isOff && this.options.coach(item).over?.(this.state)) return { at: at(OVER_MS), act: fail };
    return { at: at(isOff && lastLayer ? LOST_MS : STUCK_MS), act: helpOrFail };
  }

  private advance(skipped?: Task): void {
    const task = this.later.shift() ?? this.options.next(this.attempts, skipped);
    if (task) return this.begin(task.again && this.begun?.item === task.item ? { ...task, start: this.begun.start } : task);
    this.asked++;
    this.task = null;
    this.phase = 'finished';
  }

  private begin(task: Task, isRetry = false): void {
    this.task = task;
    this.stage = 'waiting';
    this.isRetry = isRetry;
    void this.prepare();
  }

  /** Works out how to get to the next start from wherever the cube is now. */
  private async prepare(): Promise<void> {
    const { task } = this;
    if (!this.connected || !task) return;
    const ask = ++this.asked;
    this.phase = 'preparing';
    this.problem = '';
    this.options.changed();
    try {
      let from: string;
      let way: Route;
      do {
        from = this.state;
        if (this.repeat?.from !== from) this.repeat = null;
        way = this.repeat?.way ?? await this.wayTo(task, from);
        if (ask === this.asked) await this.options.coach(task.item).prepare?.(task.item, after(from, way));
        if (ask !== this.asked) return;
        // Turned in the meantime: these turns no longer start from here.
      } while (from !== this.state);
      this.target = after(from, way);
      this.guide = new ScrambleGuide(formatTurns(turnsOf(way)));
      this.phase = 'setup';
      if (this.guide.done) this.arrive();
    } catch (error) {
      if (ask !== this.asked) return;
      console.error(error);
      this.problem = 'Couldn’t set this one up. Try the next one.';
    }
    this.options.changed();
  }

  private async wayTo(task: Task, from: string): Promise<Route> {
    const coach = this.options.coach(task.item);
    const undo = this.start !== null && after(this.start, this.trail) === from ? back(this.trail) : null;
    const setups = async (state: string) => (await coach.setups(task.item, state)).map((turns) => routeOf(parseTurns(turns)));
    let short: Route | null;
    if (task.start) {
      const ways = isLastLayer(task.item) ? (await setups(from)).filter((way) => after(from, way) === task.start) : [];
      if (undo && task.start === this.start) ways.push(undo);
      short = ways.toSorted((a, b) => effort(a) - effort(b))[0] ?? null;
    } else {
      let ways = await setups(from);
      let origin = from;
      if (!ways.length && undo) {
        origin = this.start!;
        ways = await setups(origin);
      }
      const way = this.choose(task, coach, origin, ways);
      short = way && origin !== from ? join(undo!, way) : way;
    }
    if (short && effort(short) <= LONG_SETUP) return short;
    const path = routeOf(parseTurns(await this.options.path(from, task.start ?? await coach.start(task.item))));
    return short && effort(short) <= effort(path) ? short : path;
  }

  /** While learning, a case always starts the way it's taught. In a test, it starts from any side that can be told apart. */
  private choose({ item, mode }: Task, coach: Coach, from: string, ways: readonly Route[]): Route | null {
    let pool = ways;
    if (isLastLayer(item) && (mode === 'learn' || mode === 'help' || coach.straight?.(item))) {
      const straight = ways.filter((way) => {
        const start = after(from, way);
        return works(everyLine(coach.solutions(item, start).slice(0, 1))[0], start, coach.goal(item, start));
      });
      if (straight.length) pool = straight;
      return pool.toSorted((a, b) => effort(a) - effort(b))[0] ?? null;
    }
    const least = Math.min(...pool.map(effort));
    pool = pool.filter((way) => effort(way) <= least + 2);
    return pool[Math.floor(this.random() * pool.length)] ?? null;
  }

  private arrive(): void {
    if (this.repeat) {
      this.repeat = null;
      void this.prepare();
      return;
    }
    const { item, mode } = this.task!;
    this.phase = 'ready';
    this.readyAt = this.lastAt = this.now();
    this.start = this.state;
    this.trail = [];
    const coach = this.options.coach(item);
    this.goal = coach.goal(item, this.start);
    this.follower = new Follower(item, coach, this.start, this.goal);
    this.turns = [];
    this.helping = mode === 'learn';
    this.helped = this.helping ? 1 : 0;
    this.isLed = false;
  }

  /** Shows the turns from here, or else the way back. In a test, an algorithm that's broken is simply over. */
  private help(): boolean {
    const follower = this.follower!;
    const { mode, item } = this.task!;
    if (follower.isOff && !follower.lookFrom(this.state) && mode !== 'help' && isLastLayer(item)) return false;
    if (!follower.knowsAWay) return false;
    this.helping = true;
    this.helped++;
    return true;
  }

  private finish(reached: boolean): void {
    const { item, mode, bpm } = this.task!;
    const lastLayer = isLastLayer(item);
    const { ok, slips, mistake, own, again } = this.follower!.judge(reached, this.helped > 0, this.state);

    const times = turnTimes(this.turns);
    const text = formatTurns(this.turns.map(({ turn }) => turn));
    // In the last layer, turning the top first is still looking.
    const seen = lastLayer ? Math.max(0, this.turns.findIndex(({ turn }) => turn.face !== TOP)) : 0;
    const waited = this.turns.length ? Math.round(this.turns[0].arrived - this.readyAt) : null;
    const away = waited !== null && waited > AWAY_MS;
    const firstMs = away ? null : waited;
    const gap = (i: number) => times[i] - times[i - 1];
    const stops = this.turns.map((_, i) => i).filter((i) => i > seen && gap(i) > PAUSE_MS);
    const longest = stops.toSorted((a, b) => gap(b) - gap(a))[0];
    const held = lastLayer && longest !== undefined ? this.turns[longest].due : null;

    const attempt: Attempt = {
      // Coming back to a cube that was put down, with the turns on screen, is no test.
      item, ok, mode: this.isLed || (away && this.helped) ? 'learn' : mode,
      at: this.today().toISOString(),
      day: dayOf(this.today()),
      source: 'drill',
      helped: this.helped > 0,
      firstMs,
      seeMs: firstMs === null ? null : firstMs + times[seen],
      turnMs: times.length ? times[times.length - 1] - times[seen] : 0,
      turns: countTurns(text),
      slips,
      pauses: stops.length,
      ...(mistake && { mistake }),
      ...(held && { pause: { step: held.step, before: held.text } }),
      ...(stops.length && { planned: countTurns(this.turns.slice(0, stops[0]).map(({ turn }) => turn)) }),
      ...(own && { own }),
      ...(bpm && { bpm, missed: missedBeats(text, times, bpm) }),
    };
    this.repeat = again ? { from: this.state, way: again } : null;
    this.remark = remark(attempt, this.options.earlier?.(item) ?? this.attempts.filter((a) => a.item === item), {
      again: again !== undefined, angle: this.options.coach(item).angle?.(item) ?? '',
      apart: mistake?.item && this.options.coach(item).apart?.(item, mistake.item),
    });
    this.phase = 'done';
    this.lastAt = this.now();
    this.stage = 'over';
    this.last = attempt;
    this.made = { start: this.start!, turns: text, times };
    this.attempts.push(attempt);
    this.options.save(attempt);
  }
}
