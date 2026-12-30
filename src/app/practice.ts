import { batch, computed, effect, signal, untracked } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import type { Cues } from '../cues';
import { SOLVING_HOLD } from '../cube/hold';
import { type Face, type Turn, formatTurn, parseTurn } from '../cube/state';
import type { Scrambler } from '../scramble/scrambler';
import { type Attempt, type Coach, Drill, type DrillOptions, type DrillPhase, type ItemId, type Made, type ShownWay, type Task, isClean, isLastLayer, kindOf } from '../training';
import type { StripTurn } from '../ui';
import type { AskCoach } from './answers';
import { type Preferred, coachFor } from './coaches';
import type { CubeListener } from './link';
import { halfOf, stripOf } from './solving';
import { quartersIn } from './walk';

export interface PracticeOptions extends Pick<DrillOptions, 'next' | 'save' | 'earlier'> {
  ask: AskCoach;
  /** The turns that are taught for a cross or a pair from this cube, as someone holding `hold` names them. Null if there's no one way. */
  way: (item: ItemId, state: string) => Promise<string | null>;
  path: Scrambler['path'];
  cues?: Cues;
  /** They turned this side when it was asked for: see `CubeLink.turnedAsAsked`. */
  asAsked?: (face: Face) => void;
  /** There's a better way than theirs, so before every go they choose: to try it alone, or to be led through it. */
  offers?: boolean;
  /** Set things up or judge them another way than usual. */
  coach?: Partial<Coach>;
  preferred?: Preferred;
  now?: () => number;
}

/** The coach for one thing, with everything slow asked of the worker beforehand. */
function coachIn({ ask, way, coach: own, preferred = {} }: PracticeOptions, item: ItemId): Coach {
  const direct = coachFor(item, preferred);
  const ways = new Map<string, readonly string[]>();
  return {
    ...direct,
    setups: (one, state) => ask('setups', one, state, preferred),
    start: (one) => ask('start', one, preferred),
    ...(!isLastLayer(item) && {
      solutions: (_, state) => ways.get(state) ?? [],
      prepare: async (one, state) => {
        const found = ways.has(state) ? null : await way(one, state);
        if (found) ways.set(state, [found]);
      },
    }),
    ...own,
  };
}

/** Runs one go after another on the cube, and makes visible what's happening. The rules are in Drill. Give it to `useCube`. */
export class Practice implements CubeListener {
  readonly hold = SOLVING_HOLD;
  readonly phase = signal<DrillPhase>('no-cube');
  readonly task = signal<Task | null>(null);
  /** The cube this go starts from, or null while that isn't known. */
  readonly start = signal<string | null>(null);
  /** The way to it, in cube names. */
  readonly setup = signal<readonly StripTurn[]>([]);
  /** The same, where it's the algorithm itself: all of it, how many quarter turns are done, and how often it takes, this time included. */
  readonly twice = signal<{ turns: readonly Turn[]; done: number; left: number; of: number } | null>(null);
  /** Turns shown as help, in cube names. */
  readonly hint = signal<readonly StripTurn[]>([]);
  /** They're in view, and stay until the go is over. */
  readonly isShown = signal(false);
  /** Which of the coach's ways they're on, and how far along it they are, whether it's shown or not. */
  readonly way = signal<ShownWay | null>(null);
  /** How many of their last turns fit no way. */
  readonly astray = signal(0);
  /** The turn to show on the cube, for `useNextTurn`. */
  readonly next = computed<StripTurn | undefined>(() => this.hint.value[0] ?? this.setup.value[0]);
  /** The cube on screen should be hidden: it's a blind one. */
  readonly hidden = signal(false);
  /** The last finished go, and one sentence about it, usually empty. Both stay until the next go ends. */
  readonly last = signal<Attempt | null>(null);
  readonly remark = signal('');
  readonly problem = signal('');
  /** How many goes are done. */
  readonly goes = signal(0);
  /** While true, the last go stays, and nothing new is set up until `again` or `skip`. */
  readonly stays = signal(false);
  /** How they chose to do this go: alone, or led through it. Null while they haven't. */
  readonly choice = signal<'alone' | 'led' | null>(null);
  /** They're offered that choice for this go, though not for every one. */
  readonly offered = signal(false);
  /** They're to choose first, so nobody is waiting for a turn. The first turn is a choice, too. */
  readonly asks = computed(() => (!!this.options.offers || this.offered.value) && this.phase.value === 'ready' && !this.choice.value);

  private readonly drill: Drill;
  private readonly coaches = new Map<ItemId, Coach>();
  private readonly now: () => number;
  private state = '';
  /** The metronome's tempo, if it's on. */
  private beat: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: PracticeOptions) {
    this.now = options.now ?? (() => performance.now());
    this.drill = new Drill({
      next: options.next, path: options.path, save: options.save, earlier: options.earlier, now: this.now,
      coach: (item) => this.coach(item),
      changed: () => this.sync(),
      stays: () => this.stays.peek(),
    });
    effect(() => { this.stays.value; untracked(() => this.schedule()); });
    effect(() => {
      const { value: asks } = this.asks;
      untracked(() => {
        if (!asks) this.drill.look();
        this.schedule();
      });
    });
  }

  /** What was done in the last finished go. */
  get made(): Made | null { return this.drill.made; }

  /** Milliseconds spent seeing it and turning, so far or in the last go. Ask on every frame. */
  get spent(): { seeing: number; turning: number } { return this.drill.spent; }

  /** The turns that would finish this go, shown or not, in cube names. */
  get ahead(): readonly Turn[] { return this.drill.ahead; }

  /** Doing the same turns again finishes the last one, so that comes next. */
  get repeats(): boolean { return this.drill.repeats; }

  /** Every go so far. `goes` says when there's one more. */
  get attempts(): readonly Attempt[] { return this.drill.attempts; }

  /** The turns out of view, for whoever is learning an algorithm and wants to try it from memory. */
  hide(): void { this.drill.hide(); }

  /** The last one again, from the same start. */
  again(): void { this.drill.again(); }
  /** On to the next one. */
  skip(): void { this.drill.skip(); }
  /** Shows the turns, if this is something with a right way. `led` is for someone who wants to be taken through it, not just helped on. */
  async show(led = false): Promise<void> {
    if (!this.drill.task || kindOf(this.drill.task.item) === 'look') return;
    await this.prepare();
    this.drill.show(led);
  }

  /** They were told what comes next. */
  told(): void { this.drill.told(); }
  /** After turns of their own: from now on `way` is the one from here. False if there's none. */
  async goOnFromHere(): Promise<boolean> {
    await this.prepare();
    this.drill.goOnFromHere();
    return !this.drill.astray;
  }
  /** Sets the next one up again, from wherever the cube is now. */
  reroute(): void { this.drill.reroute(); }

  cubeState(state: string): void { this.state = state; this.drill.cubeState(state); }
  cubeTurn(move: CubeMove): void {
    this.state = move.state;
    const turn = parseTurn(move.turn);
    const { phase, guide } = this.drill;
    if (phase === 'setup' && !guide.wrong && guide.expects(turn)) this.options.asAsked?.(turn.face);
    this.drill.cubeTurn(move);
  }
  cubeTilt(): void {}
  cubeGone(): void { this.drill.cubeGone(); }

  private coach(item: ItemId): Coach {
    let coach = this.coaches.get(item);
    if (!coach) this.coaches.set(item, coach = coachIn(this.options, item));
    return coach;
  }

  /** Help may be about to be shown, for the cube as it is now. */
  private async prepare(): Promise<void> {
    const { task } = this.drill;
    let state: string;
    do {
      state = this.state;
      if (task) await this.coach(task.item).prepare?.(task.item, state).catch(console.error);
    } while (state !== this.state);
  }

  private sync(): void {
    const { drill } = this;
    const isNew = drill.last !== this.last.peek();
    batch(() => {
      this.phase.value = drill.phase;
      this.task.value = drill.task;
      if (['setup', 'ready'].includes(drill.phase)) this.start.value = drill.target;
      this.setup.value = drill.phase === 'setup' ? stripOf(drill.guide, this.setup.peek()) : [];
      const { steps: turns, todo, wrong: isAstray } = drill.guide;
      if (drill.phase !== 'setup' || !drill.round) this.twice.value = null;
      // A wrong turn leaves it where it was.
      else if (!isAstray || !this.twice.peek()) this.twice.value = { turns, done: quartersIn(turns) - quartersIn(todo), ...drill.round };
      const { hint, wrong } = drill;
      const before = this.hint.peek();
      this.hint.value = hint.map((turn, i) => halfOf({ id: `hint ${hint.length - i}`, text: formatTurn(turn), wrong: wrong && i === 0 }, before));
      this.isShown.value = hint.length > 0;
      this.astray.value = drill.astray;
      // The same as long as it says the same, for whoever shows it.
      if (JSON.stringify(drill.way) !== JSON.stringify(this.way.peek())) this.way.value = drill.way;
      this.hidden.value = drill.hidden;
      this.last.value = drill.last;
      this.remark.value = drill.remark;
      this.problem.value = drill.problem;
      this.goes.value = drill.attempts.length;
    });
    this.beatOn();
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    const { wakeAt } = this.drill;
    if (wakeAt !== null && !this.asks.peek()) this.timer = setTimeout(() => void this.wake(), Math.max(0, wakeAt - this.now()));
  }

  private async wake(): Promise<void> {
    await this.prepare();
    this.drill.tick();
    // It was turned in the meantime, so it isn't due yet.
    this.sync();
  }

  private beatOn(): void {
    const { drill, options: { cues } } = this;
    const bpm = drill.phase === 'ready' || drill.phase === 'turning' ? drill.task!.bpm ?? null : null;
    if (bpm !== this.beat) cues?.metronome(this.beat = bpm);
  }
}
