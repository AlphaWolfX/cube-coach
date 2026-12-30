import type { CubeMove } from '../bluetooth/session';
import { mergedText, prepareCross } from '../cross';
import { SOLVED, type Turn, applyTurns, formatTurns, invertTurns, isSolved, parseTurn, parseTurns } from '../cube/state';
import { ScrambleGuide } from '../scramble/guide';
import type { Scrambler } from '../scramble/scrambler';
import { turnTimes } from './clock';
import { type Before, type Heard, type Side, aboutToStart, chancesOf, goesOwnWay, isScrambled, likeliest, turnedOver, turnsOf } from './own';
import { type Penalty, type Recording, type Solve, type SolveEntry, countTurns } from './solve';
import { type Quat, TiltLog, angleBetween, plain, turnedBy } from './tilt';

/**
 * no-cube: waiting for a connection. preparing: working out turns to show.
 * scrambling: following the scramble. own: turning it their own way, so there's nothing to follow.
 * ready: the next turn starts the timer. solving: it's running.
 */
export type Phase = 'no-cube' | 'preparing' | 'scrambling' | 'own' | 'ready' | 'solving';

export const INSPECTION_MS = 15_000;
/** Someone who still hasn't started by now is doing something else, so the countdown waits for them again. */
const INSPECTION_OVER_MS = 17_000;
/** Tilting the scrambled cube this far means it was picked up to look at. */
const PICKED_UP = (30 * Math.PI) / 180;
/** After this many wrong turns, new turns from here are quicker than undoing them all. */
const REROUTE_AFTER = 6;
const TILT_BEFORE_START_MS = 60_000;
/** A running solve is written down this often. */
const KEEP_EVERY_MS = 1_000;

/** Without a turn for this long, they've finished scrambling. Turned over, that's clear much sooner. */
const SCRAMBLED_MS = 2_000;
const TURNED_OVER_MS = 400;
/** The start of a solve that's running is only moved for a good reason: a stop to think in the cross belongs to it. Most of all if the cube was as they found it. */
const MOVE_START = { unsure: 3, found: 2, scrambled: 0.5, earlier: 0 };
/** Solving is only shown in place of scrambling once it's this much likelier. */
const SEE_START = 1;
/** Turns from a solved cube that nobody asked for become a scramble only after this many. */
const LEAST_SCRAMBLE = 7;
/** Nobody solves a cube in fewer turns. They took back what they did, or did a trick. */
const LEAST_TURNS = 20;
/** A scramble of their own is shown as they did it, unless there's a much shorter one. */
const LONG_SCRAMBLE = 25;

export interface FlowOptions {
  scrambler: Scrambler;
  /** Must store the solve before anything else happens to it. */
  save: (solve: Solve, recording: Recording) => void;
  /**
   * The solve so far, as a DNF: after its first turn and then about once a second, so it isn't lost if the
   * app is closed. Null once it turns out not to be a solve. `save` gets the same `id` in the end.
   */
  keep?: (entry: SolveEntry | null) => void;
  changed: () => void;
  /** A solve turns out to have begun a while ago, at `target`, or later than it seemed. `solved` has its turns so far. */
  began?: () => void;
  /** How the cube is held. */
  side?: () => Side | null;
  inspection: () => boolean;
  now?: () => number;
  today?: () => Date;
}

/** Runs one solve after another from what the cube reports. Knows nothing about the screen. */
export class SolveFlow {
  phase: Phase = 'no-cube';
  scramble = '';
  guide = new ScrambleGuide('');
  problem = '';
  /** The scrambled cube a solve starts from. */
  target = SOLVED;

  private cube: string | null = null;
  private state = SOLVED;
  private asked = 0;

  private readyAt = 0;
  /** How the cube was held when the countdown began to wait, and when it was picked up after that. */
  private resting: Quat | null = null;
  private pickedUpAt: number | null = null;

  private id = '';
  private startedAt = 0;
  private startedOn = new Date(0);
  /** Started after the 15 seconds. */
  private late = false;
  private keptAt = 0;
  private turns: Heard[] = [];
  private tilt = new TiltLog();

  /** Set once they go their own way: what they do doesn't have to lead to the scramble any more. `start` is where their solve starts, once that's known. */
  private own: { start: string; scramble: string; isSure: boolean } | null = null;
  /** Everything since the turns on screen were worked out, whether or not it followed them. */
  private heard: Heard[] = [];
  private before: Before = { state: SOLVED, side: null };
  /** Turns that make `before` from a solved cube. Null until that's known. */
  private beforeText: string | null = '';
  /** The first of them that didn't follow the turns on screen, and those that were still to do then. */
  private strayed: { at: number; asked: readonly Turn[] } | null = null;
  private heardFrom = 0;
  private side: Side | null = null;
  private sideAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly now: () => number;
  private readonly today: () => Date;

  constructor(private readonly options: FlowOptions) {
    this.now = options.now ?? (() => performance.now());
    this.today = options.today ?? (() => new Date());
  }

  get elapsed(): number { return this.phase === 'solving' ? this.now() - this.startedAt : 0; }

  /** Milliseconds of inspection left, below zero when over; null if there's no countdown. It runs from when the cube is picked up. */
  get inspectionLeft(): number | null {
    return this.phase === 'ready' && this.options.inspection() ? INSPECTION_MS - this.inspected : null;
  }

  private get inspected(): number { return this.pickedUpAt === null || this.tooLate ? 0 : this.now() - this.pickedUpAt; }
  private get tooLate(): boolean { return this.pickedUpAt !== null && this.now() - this.pickedUpAt >= INSPECTION_OVER_MS; }

  /** They're not following the scramble on screen, or this solve doesn't start from it. */
  get isOwn(): boolean { return this.own !== null; }
  /** While they go their own way: whether that's away from a solved cube. Otherwise they finish one that was already begun, or play. */
  get isScrambling(): boolean { return isSolved(this.before.state) || isScrambled(this.state); }
  /** The turns of the running solve, and when each was made, in milliseconds from its first turn. */
  get solved(): readonly { turn: Turn; state: string; time: number }[] {
    return this.turns.map(({ turn, state, arrived }) => ({ turn: parseTurn(turn), state, time: arrived - this.startedAt }));
  }

  /** The cube connected, or its state had to be corrected. */
  cubeState(state: string, cube: string): void {
    const { phase, own } = this;
    this.cube = cube;
    this.state = state;
    if (phase === 'solving') {
      // The last turns never arrived, so nobody knows quite when it was solved. It was no later than now.
      if (isSolved(state)) this.finish('', this.elapsed);
      return;
    }
    this.hear(state);
    // Still as they scrambled it.
    if (own?.start === state) return this.readyForOwn();
    if (phase === 'own' && !isSolved(state)) return this.wait();
    this.own = null;
    void this.prepare();
  }

  /** With `isIdle` nobody was asked for a turn, so it's no mistake. */
  cubeTurn({ turn, state, localTime, cubeTime }: CubeMove, isIdle = false): void {
    this.state = state;
    this.feel();
    const heard: Heard = { turn, state, localTime, cubeTime, arrived: this.now(), side: this.side };
    this.heard.push(heard);
    switch (this.phase) {
      case 'preparing':
        this.strayed ??= { at: this.heard.length - 1, asked: [] };
        this.notice(isIdle);
        break;
      case 'scrambling': {
        const asked = this.guide.todo.slice();
        if (!isIdle) this.guide.follow(parseTurn(turn));
        if (state === this.target) this.becomeReady();
        else if (!isIdle && !this.guide.wrong) this.strayed = null;
        else {
          this.strayed ??= { at: this.heard.length - 1, asked: isIdle ? [] : asked };
          if (!this.notice(isIdle) && (isIdle || this.guide.wrong >= REROUTE_AFTER)) void this.prepare();
        }
        break;
      }
      case 'own':
        if (isSolved(state) || this.isTakenBack) this.finishOwn();
        else this.look();
        break;
      case 'ready':
        this.start();
        this.turns.push(heard);
        this.keep();
        this.wait();
        break;
      case 'solving':
        this.turns.push(heard);
        if (isSolved(state)) this.finish('');
        // A turn that was straight away undone was a slip, not the start of a solve.
        else if (state === this.target && this.turns.length === 2) {
          this.phase = 'ready';
          this.turns = [];
          this.heard.length -= 2;
          this.options.keep?.(null);
        } else if (this.own && !this.own.isSure && this.isTakenBack) this.discard();
        else {
          this.look();
          if (this.phase === 'solving' && this.now() - this.keptAt >= KEEP_EVERY_MS) this.keep();
        }
        break;
    }
    if (isSolved(state) && this.phase !== 'solving') this.hear(state);
    this.options.changed();
  }

  cubeTilt(q: Quat): void {
    if (this.phase === 'no-cube') return;
    this.tilt.add(this.now(), q);
    const before = this.side;
    this.feel();
    if (turnedOver(before, this.side)) this.wait();
    if (this.phase === 'solving') return;
    this.tilt.forgetBefore(this.now() - TILT_BEFORE_START_MS);
    if (this.phase !== 'ready') return;
    if (this.tooLate) this.waitForPickUp();
    this.resting ??= plain(q);
    if (this.pickedUpAt === null && angleBetween(this.resting, q) > PICKED_UP) this.pickedUpAt = this.now();
  }

  /** The cube was put straight on screen, by this much. It didn't move itself, so that's no rotation and nobody picked it up. */
  cubeCentred(by: Quat): void {
    this.tilt.correct(by);
    this.resting &&= turnedBy(by, this.resting);
    this.side = null;
    this.feel();
  }

  cubeGone(): void {
    if (this.phase === 'solving') {
      if (this.own && !this.own.isSure) this.options.keep?.(null);
      else this.finish('DNF', this.elapsed);
    }
    if (this.phase !== 'ready') this.own = null;
    clearTimeout(this.timer);
    this.cube = this.side = null;
    this.asked++;
    this.phase = 'no-cube';
    this.options.changed();
  }

  /** Give up on this solve. It is kept as a DNF. */
  stop(): void {
    if (this.phase === 'solving') this.finish('DNF', this.elapsed);
  }

  /** It wasn't a solve after all, for example a knock that started the timer. Goes back to the same scramble and keeps nothing. */
  discard(): void {
    if (this.phase !== 'solving') return;
    this.options.keep?.(null);
    this.follow();
  }

  /** Goes on with this scramble. Without one, a new one is made. */
  use(scramble = ''): void {
    if (this.phase === 'solving') return;
    this.scramble = scramble;
    this.follow();
  }

  /** Shows the way from here to the scramble there was. */
  follow(): void {
    this.own = null;
    this.hear(this.state);
    void this.prepare();
  }

  /** They say that what they're turning isn't meant to follow the scramble. */
  goOwnWay(): void {
    if (this.phase !== 'scrambling' && this.phase !== 'preparing') return;
    this.leave();
    const from = this.firstOwn;
    // Then it's a solve, if it can be one.
    if (this.heard.length > from && isScrambled(this.stateBefore(from))) {
      this.startAt(from);
      this.own!.isSure = true;
    } else this.look();
    this.options.changed();
  }

  /** What's running is a solve for sure, for example because they asked for help with it. */
  settle(): void { if (this.own && this.phase === 'solving') this.own.isSure = true; }

  /** Works out which turns to show from wherever the cube is now. */
  private async prepare(): Promise<void> {
    if (this.cube === null) return;
    const ask = ++this.asked;
    this.phase = 'preparing';
    this.problem = '';
    this.options.changed();
    try {
      if (!this.scramble) {
        const scramble = await this.options.scrambler.scramble();
        if (ask !== this.asked) return;
        this.scramble = scramble;
      }
      this.target = applyTurns(SOLVED, this.scramble);
      let from: string;
      let turns: string;
      do {
        from = this.state;
        turns = isSolved(from) ? this.scramble : await this.options.scrambler.path(from, this.target);
        if (ask !== this.asked) return;
        // Turned in the meantime: these turns no longer start from here.
      } while (from !== this.state);
      this.guide = new ScrambleGuide(turns);
      this.beforeText ??= mergedText(parseTurns([this.scramble, invertTurns(turns), invertTurns(formatTurns(turnsOf(this.heard)))].join(' ')));
      this.phase = 'scrambling';
      if (this.guide.done) this.becomeReady();
    } catch (error) {
      if (ask !== this.asked) return;
      console.error(error);
      this.problem = 'Couldn’t make a scramble. Close and reopen the app.';
    }
    this.options.changed();
  }

  private becomeReady(): void {
    this.phase = 'ready';
    this.readyAt = this.now();
    this.turns = [];
    this.tilt = new TiltLog();
    this.hear(this.state);
    this.waitForPickUp();
  }

  private waitForPickUp(): void { this.resting = this.pickedUpAt = null; }

  private start(): void {
    this.phase = 'solving';
    this.id = crypto.randomUUID();
    this.startedAt = this.now();
    this.startedOn = this.today();
    this.late = this.options.inspection() && this.inspected > INSPECTION_MS;
  }

  /** From now on it listens for whether they go their own way. */
  private hear(state: string): void {
    clearTimeout(this.timer);
    this.heard = [];
    this.heardFrom = this.now();
    this.before = { state, side: this.side };
    this.beforeText = isSolved(state) ? '' : null;
    this.strayed = null;
    // Building the table for that takes a moment, which nobody notices now.
    if (!isPrepared) setTimeout(prepareCross, 500);
    isPrepared = true;
  }

  /** White or yellow up. On the way from one to the other it's neither, and that says nothing. */
  private feel(): void {
    const side = this.options.side?.();
    if (side?.up !== 'U' && side?.up !== 'D') return;
    if (side.up !== this.side?.up) this.sideAt = this.now();
    this.side = side;
  }

  private stateBefore(turn: number): string { return turn ? this.heard[turn - 1].state : this.before.state; }
  /** The first turn that can be their own. One or two that were asked for as well were only chance. */
  private get firstOwn(): number { return !this.strayed || this.strayed.at <= 2 ? 0 : this.strayed.at; }
  private get isTakenBack(): boolean { return !mergedText(turnsOf(this.heard.slice(this.firstOwn))); }

  /** Whether they've stopped following the scramble by now. Then there's nothing to undo. */
  private notice(isIdle: boolean): boolean {
    const { strayed, state } = this;
    if (!strayed || isSolved(state)) return false;
    const done = parseTurns(mergedText(turnsOf(this.heard.slice(strayed.at))));
    const isOver = turnedOver(this.before.side, this.side) && isScrambled(this.stateBefore(strayed.at));
    // Playing with a solved cube, or finishing one that was given up, is neither a scramble nor a solve.
    if (isIdle && (!isScrambled(state) || isSolved(this.before.state) && done.length < LEAST_SCRAMBLE)) return false;
    if (!(isOver && done.length > 1) && !goesOwnWay(done, strayed.asked)) return false;
    this.leave();
    this.look(0);
    return true;
  }

  private leave(): void {
    this.asked++;
    this.own = { start: '', scramble: '', isSure: false };
    this.phase = 'own';
    this.problem = '';
  }

  /** Whether they're scrambling or solving by now, and since when. */
  private look(sees = SEE_START): void {
    const { own, phase } = this;
    if (!own || own.isSure) return;
    const chances = chancesOf(this.before, this.heard).filter(({ from }) => from >= this.firstOwn);
    const best = likeliest(chances);
    if (phase === 'own') {
      if (best && best.odds > sees) this.startAt(best.from);
    } else {
      const from = this.heard.length - this.turns.length;
      const now = chances.find((chance) => chance.from === from)?.odds ?? -Infinity;
      const needs = !best?.crossDone ? MOVE_START.unsure : best.from < from ? MOVE_START.earlier : from ? MOVE_START.scrambled : MOVE_START.found;
      if (best && best.odds > Math.max(0, now + needs)) this.startAt(best.from);
      else if (now < -MOVE_START.unsure) this.stillScrambling();
    }
    if (best?.crossDone && this.phase === 'solving') own.isSure = true;
    this.wait();
  }

  /** Time tells as well: whoever has finished scrambling stops, and turns the cube over. */
  private wait(): void {
    clearTimeout(this.timer);
    if (!this.own || this.own.isSure || (this.phase !== 'own' && this.phase !== 'solving')) return;
    const { heard, before, now } = this;
    const last = heard.at(-1);
    const isOver = turnedOver(last?.side ?? before.side, this.side);
    const since = last?.arrived ?? this.heardFrom;
    const next = [...(isOver ? [this.sideAt + TURNED_OVER_MS] : []), since + SCRAMBLED_MS, since + 5_000].filter((at) => at > now()).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    this.timer = setTimeout(() => {
      if (now() < next || !this.stopped(isOver)) this.wait();
    }, next - now());
  }

  /** They haven't turned a side for a while. Whether the solve is still to begin. */
  private stopped(isOver: boolean): boolean {
    const last = this.heard.at(-1);
    if (!isScrambled(this.state)) return false;
    if (this.phase === 'solving') {
      const pause = last ? this.now() - last.arrived : 0;
      const now = chancesOf(this.before, this.heard).find(({ from }) => from === this.heard.length - this.turns.length)?.odds ?? -Infinity;
      if (aboutToStart(pause, isOver) < now + MOVE_START.unsure) return false;
      this.options.keep?.(null);
    }
    this.readyForOwn(isOver);
    return true;
  }

  /** The cube is as they want it. */
  private readyForOwn(isOver = false): void {
    this.phase = 'ready';
    this.target = this.state;
    this.turns = [];
    this.readyAt = this.heard.at(-1)?.arrived ?? this.now();
    this.waitForPickUp();
    if (isOver) this.pickedUpAt = this.now();
    this.nameScramble(this.heard.length);
    this.options.changed();
  }

  /** The solve began with this turn. */
  private startAt(from: number): void {
    const isNew = this.phase !== 'solving';
    this.phase = 'solving';
    if (isNew) this.id = crypto.randomUUID();
    const { arrived } = this.heard[from];
    this.target = this.stateBefore(from);
    this.turns = this.heard.slice(from);
    this.startedAt = arrived;
    this.startedOn = new Date(this.today().getTime() - (this.now() - arrived));
    this.readyAt = from ? this.heard[from - 1].arrived : arrived;
    this.late = false;
    this.nameScramble(from);
    this.keep();
    this.options.began?.();
  }

  private stillScrambling(): void {
    this.phase = 'own';
    this.turns = [];
    this.own!.start = this.own!.scramble = '';
    this.options.keep?.(null);
  }

  /** Solved, or back where they left the scramble. A solve that only shows at the very end still counts. */
  private finishOwn(): void {
    const enough = chancesOf(this.before, this.heard).filter(({ from }) => from >= this.firstOwn && countTurns(turnsOf(this.heard.slice(from))) >= LEAST_TURNS);
    const best = isSolved(this.state) && !this.isTakenBack && likeliest(enough);
    if (!best) return this.follow();
    this.startAt(best.from);
    this.finish('');
  }

  /** The turns that make the cube their solve starts with: those they did, or a shorter way there. */
  private nameScramble(from: number): void {
    const own = this.own!;
    const start = own.start = this.target;
    const leads = (text: string) => (applyTurns(SOLVED, text) === start ? text : '');
    own.scramble = this.beforeText === null ? '' : leads(mergedText([...parseTurns(this.beforeText), ...turnsOf(this.heard.slice(0, from))]));
    if (own.scramble && isSolved(this.before.state) && parseTurns(own.scramble).length <= LONG_SCRAMBLE) return;
    this.options.scrambler.path(SOLVED, start).then((text) => {
      if (this.own === own && own.start === start) own.scramble = leads(text) || own.scramble;
    }, console.error);
  }

  private keep(): void {
    this.keptAt = this.now();
    this.options.keep?.(this.entry('DNF', this.elapsed));
  }

  /** `time` if it isn't when the last turn was made. */
  private entry(penalty: Penalty, time?: number): SolveEntry {
    const { id } = this;
    const times = turnTimes(this.turns);
    const turns = this.turns.map(({ turn }) => turn).join(' ');
    const solve: Solve = {
      id,
      at: this.startedOn.toISOString(),
      time: Math.round(time ?? times[times.length - 1]),
      penalty,
      scramble: this.own ? this.own.scramble : this.scramble,
      turns: countTurns(turns),
      thinking: Math.max(0, Math.round(this.startedAt - this.readyAt)),
      complete: applyTurns(this.target, turns) === this.state,
      updatedAt: this.today().getTime(),
      deletedAt: null,
    };
    return { solve, recording: { id, start: this.target, turns, times, tilt: this.tilt.pack(this.startedAt, this.own ? this.readyAt : undefined), cube: this.cube ?? '' } };
  }

  private finish(penalty: Penalty, time?: number): void {
    const { solve, recording } = this.entry(penalty || (this.late ? '+2' : ''), time);
    if (this.own && penalty !== 'DNF' && solve.turns < LEAST_TURNS) return this.discard();
    this.options.save(solve, recording!);
    // One they didn't use is still there for the next solve.
    if (!this.own) this.scramble = '';
    this.follow();
  }
}

let isPrepared = false;
