import type { CubeMove } from '../bluetooth/session';
import { SOLVING_HOLD, readAlg } from '../cube/hold';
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
import { type Route, add, back, join, quarterCount, routeOf, turnCount, turnsOf } from './route';
import { remark } from './say';
import { type Attempt, type Coach, type Goal, type ItemId, type NextTask, type Task, isLastLayer, kindOf } from './types';

/**
 * setup: follow `guide` to the next start. ready: the next turn starts the go. turning: it's running.
 * done: it's over, and the next one starts by itself. finished: nothing left to practise.
 */
export type DrillPhase = 'no-cube' | 'preparing' | 'setup' | 'ready' | 'turning' | 'done' | 'finished';

/** Planned turns come without long stops, so in a blind cross this is the end of the plan. */
const BLIND_MS = 3_000;
/** With more wrong turns than this, taking them back one by one leads nowhere. After this long the go is over. */
const ASTRAY = 4;
const LOST_MS = 5_000;
/** Stopping with the first two layers whole means the algorithm is finished, right or wrong. */
const OVER_MS = 1_500;
/** Before the next set-up there's time to look at the result, and to line up the top. After turns that were shown there's more to look at. */
export const SETTLE_MS = { short: 800, lastLayer: 1_500, shown: 2_000 };
/** A stop this long while turning is worth noticing. */
const PAUSE_MS = 1_000;
/** Longer than this before the first turn, and the cube was put down. */
const AWAY_MS = 60_000;
const REROUTE_AFTER = 6;

/**
 * What was done in one go: the cube it started from, every turn in cube names, and milliseconds from the first turn to
 * each. `planned`: how many of them came before the first long stop, if there was one.
 */
export interface Made { start: string; turns: string; times: readonly number[]; planned?: number }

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

  /**
   * The way there is the algorithm itself: done twice or three times, it brings the cube back. So that's more goes to
   * learn it by. `left` counts them, this one included, and `of` is how often it takes. Null for any other way there.
   */
  round: { left: number; of: number } | null = null;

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
  /** The turns from here are in view. Once they are, they stay. */
  isShown = false;
  /** They were, or they were told what comes next. */
  private helped = false;
  /** With a round to go after this one: the cube that begins from. */
  private between: string | null = null;
  /** The turns since the first one that fits no way, and what was left to do before it. */
  private off: { turns: Turn[]; rest: readonly Turn[] } | null = null;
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
  get ahead(): Turn[] { return !this.isRunning ? [] : this.off?.rest.length ? [...this.undoing, ...this.off.rest] : this.follower!.ahead; }
  private get undoing(): Turn[] { return this.off ? turnsOf(back(routeOf(this.off.turns))) : []; }

  /** Those of them to show now. */
  get hint(): Turn[] { return this.isShown ? this.ahead : []; }

  /** The way those turns belong to, whether they're shown or not. */
  get way(): ShownWay | null { return this.isRunning ? this.follower!.way : null; }

  /** How many of the last turns fit no way. In the last layer that means they're wrong. */
  get astray(): number { return this.isRunning && this.off ? turnCount(routeOf(this.off.turns)) : 0; }

  /** Quarter turns to take back first. */
  get back(): number { return this.isRunning && this.off ? quarterCount(routeOf(this.off.turns)) : 0; }

  /** The hint starts by taking back a wrong turn. */
  get wrong(): boolean { return this.hint.length > 0 && this.astray > 0; }

  /** The set-up will be the same turns once more, because they finish the last one. */
  get repeats(): boolean { return this.repeat !== null; }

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
      const { ahead: rest } = follower;
      this.turns.push({ turn, localTime, cubeTime, arrived: this.lastAt, due: follower.due });
      follower.follow(turn);
      if (follower.isOff) (this.off ??= { turns: [], rest }).turns.push(turn);
      else this.off = null;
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

  /** They'd rather try without the turns in view. What they're learning only counts as done alone if that's before the first one, and whoever asked for the turns has seen them. */
  hide(): void {
    if (!this.task) return;
    this.isShown = false;
    if (this.task.mode === 'learn') {
      this.task = { ...this.task, mode: 'test', named: true };
      if (this.phase !== 'turning') this.helped = false;
    }
    this.options.changed();
  }

  /** They were told what comes next, so they didn't do this one alone. */
  told(): void { this.helped = true; }

  /** A cross or a pair can go on from anywhere: from now on it's about the way from here, if the coach has one. */
  goOnFromHere(): void {
    if (!this.astray || isLastLayer(this.task!.item) || !this.follower!.lookFrom(this.state)) return;
    this.off = null;
    this.options.changed();
  }

  /** The set-up again, from wherever the cube is now. */
  reroute(): void { if (this.phase === 'setup') void this.prepare(); }

  /** Only now do they begin to look: until then there was something to choose. */
  look(): void { if (this.phase === 'ready') this.readyAt = this.lastAt = this.now(); }

  private get isRunning(): boolean { return this.phase === 'ready' || this.phase === 'turning'; }

  private upcoming(): { at: number; act: () => void } | null {
    if (this.phase === 'done') return this.options.stays?.() ? null : { at: this.lastAt + this.settleMs, act: () => this.advance() };
    if (!this.isRunning || this.isShown) return null;
    const { mode, item } = this.task!;
    const failAfter = (wait: number) => ({ at: this.lastAt + wait, act: () => this.finish(false) });
    // Planning a blind cross has no limit here.
    if (mode === 'blind') return this.phase === 'ready' ? null : failAfter(BLIND_MS);
    // Everyone can take as long as they like. The turns only come if they ask for them.
    if (!isLastLayer(item) || !this.off) return null;
    if (this.options.coach(item).over?.(this.state)) return failAfter(OVER_MS);
    return this.astray > ASTRAY ? failAfter(LOST_MS) : null;
  }

  private get settleMs(): number {
    const { mode, helped, item } = this.last!;
    return mode === 'learn' || helped ? SETTLE_MS.shown : isLastLayer(item) ? SETTLE_MS.lastLayer : SETTLE_MS.short;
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
      let round: ReturnType<Drill['roundFrom']>;
      do {
        from = this.state;
        if (this.repeat?.from !== from) this.repeat = null;
        round = this.repeat ? null : this.roundFrom(task, from);
        way = this.repeat?.way ?? round?.way ?? await this.wayTo(task, from);
        if (ask === this.asked) await this.options.coach(task.item).prepare?.(task.item, after(from, way));
        if (ask !== this.asked) return;
        // Turned in the meantime: these turns no longer start from here.
      } while (from !== this.state);
      this.target = after(from, way);
      this.round = round && { left: round.left, of: round.of };
      this.between = round && round.left > 2 ? this.target : null;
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

  /** From a finished cube, the algorithm they're learning, if one or two more leave it finished again. Some need the top turned in between. */
  private roundFrom({ item, mode, start }: Task, from: string): { way: Route; left: number; of: number } | null {
    const coach = this.options.coach(item);
    const isBetween = from === this.between;
    if (kindOf(item) !== 'pll' || mode !== 'learn' || start || !(isBetween || coach.goal(item, from)(from))) return null;
    const [taught] = coach.solutions(item, from);
    // Nobody can go on without a stop if the whole cube lies another way after the first time.
    if (!taught || readAlg(taught, SOLVING_HOLD).at(-1)!.hold.front !== SOLVING_HOLD.front) return null;
    const [line] = everyLine([taught]);
    const ways = ([0, 1, 2, 3] as const).map((quarters) => (quarters ? add(line.route, { face: TOP, quarters }) : line.route));
    const lastFrom = (state: string) => ways.find((way) => works(line, after(state, way), coach.goal(item, after(state, way))));
    const last = lastFrom(from);
    if (last) return { way: last, left: 2, of: isBetween ? 3 : 2 };
    const first = isBetween ? undefined : ways.find((way) => lastFrom(after(from, way)));
    return first ? { way: first, left: 3, of: 3 } : null;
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
    if (this.repeat || this.between) {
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
    this.isShown = mode === 'learn';
    this.helped = mode === 'learn';
    this.off = null;
    this.isLed = false;
  }

  /** Shows the turns from here, or else the way back. In a test, an algorithm that's broken is simply over. */
  private help(): boolean {
    const follower = this.follower!;
    const { mode, item } = this.task!;
    if (follower.isOff) {
      if (follower.lookFrom(this.state)) this.off = null;
      else if (mode !== 'help' && isLastLayer(item) && this.astray > ASTRAY) return false;
    }
    if (!follower.knowsAWay) return false;
    this.isShown = this.helped = true;
    return true;
  }

  private finish(reached: boolean): void {
    const { item, mode, bpm } = this.task!;
    const lastLayer = isLastLayer(item);
    const { ok, slips, mistake, own, again } = this.follower!.judge(reached, this.helped, this.state);
    // Which of the listed ones it was done by, unless it took a detour.
    const followed = lastLayer && ok && !own && mistake?.kind !== 'long' ? this.follower!.way : null;
    const way = followed ? this.options.coach(item).solutions(item, followed.from)[followed.alg] : undefined;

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
      helped: this.helped,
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
      ...(way && { way }),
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
    this.made = { start: this.start!, turns: text, times, ...(stops.length && { planned: stops[0] }) };
    this.attempts.push(attempt);
    this.options.save(attempt);
  }
}
