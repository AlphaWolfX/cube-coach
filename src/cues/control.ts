import { FACES, type Turn, applyTurn, parseTurn } from '../cube/state';
import { type Quat, TipOver } from './tip';

/**
 * next: any side turned four times the same way.
 * again: any side back and forth, twice.
 * more: the cube tipped over and straight back.
 * Each leaves the cube exactly as it was.
 */
export type Command = 'next' | 'again' | 'more';

/** Show one at a time, and stop once that command has been used. */
export const HINTS: Record<Command, string> = {
  next: 'Turn any side all the way round for the next one.',
  again: 'Turn any side back and forth twice to go again.',
  more: 'Flip the cube upside down and straight back to see why.',
};

/** What the cube reports for each quarter turn, in cube names. */
export interface ReportedTurn {
  turn: string;
  /** The whole cube after the turn. */
  state: string;
  localTime: number | null;
  cubeTime: number | null;
}

const LENGTH = 4;
/** The hands must have stopped before a command: this long since the result appeared... */
const STILL_AT_FIRST_MS = 500;
/** ...and this long since any earlier turn. Longer than a gap, or the last four of many turns would count. */
const STILL_BEFORE_MS = 1_000;
const LONGEST_GAP_MS = 800;
/** And after it, for this long or this many times its longest gap. Anyone turning on and on makes a fifth turn sooner. */
const STILL_AFTER_MS = 500;
const STILL_AFTER_GAPS = 1.5;
/** Bluetooth can deliver a turn this much later than the one before it. */
const DELIVERY_MS = 200;
/** A second turn later than this comes too late to excuse a wrong first one. */
const DOUBT_MS = 300;

interface Made {
  quarters: Turn['quarters'];
  report: ReportedTurn;
  arrived: number;
  /** Milliseconds since the one before. */
  gap: number;
}

/**
 * Lets the cube work the app while both hands are on it.
 *
 * Open it only while something finished is on screen: a solve, a drill, a step of a lesson.
 * It has no timers of its own. Call `check` at `dueAt`.
 */
export class CubeControl {
  /** The cube when this was opened. */
  private home: string | null = null;
  private state = '';
  private commands: readonly Command[] = [];
  /** When the hands will have been still for long enough. */
  private readyAt = 0;
  private face = '';
  private made: Made[] = [];
  private readonly tip = new TipOver();

  get isOpen(): boolean { return this.home !== null; }

  /** Until when the last turns might be a command instead of a mistake. */
  get doubtUntil(): number {
    if (!this.made.length) return -Infinity;
    return this.made.length === 1 ? this.made[0].arrived + DOUBT_MS : this.dueAt!;
  }

  get dueAt(): number | null {
    const last = this.made[this.made.length - 1];
    if (!last) return this.tip.dueAt;
    if (this.made.length < LENGTH) return last.arrived + LONGEST_GAP_MS + DELIVERY_MS;
    return last.arrived + Math.max(STILL_AFTER_MS, STILL_AFTER_GAPS * Math.max(...this.made.slice(1).map(({ gap }) => gap)));
  }

  open(state: string, now: number, commands: readonly Command[] = ['next', 'again', 'more']): void {
    this.home = this.state = state;
    this.commands = commands;
    this.readyAt = now + STILL_AT_FIRST_MS;
    this.forget();
  }

  close(): void {
    this.home = null;
    this.forget();
  }

  /** The cube's state was read again. If it isn't what it was, nothing here can be trusted. */
  correct(state: string): void { if (state !== this.state) this.close(); }

  turn(report: ReportedTurn, now: number): void {
    if (!this.isOpen) return;
    const { face, quarters } = parseTurn(report.turn);
    const before = this.state;
    this.state = applyTurn(before, { face, quarters });
    if (this.state !== report.state) {
      // The turn that finished the solve can arrive just after opening. Anything else is out of step.
      if (report.state === before) this.state = before;
      else this.close();
      return;
    }
    this.tip.reset();
    const last = this.made[this.made.length - 1];
    const next = { quarters, report, arrived: now, gap: last ? between(last.report, report) : 0 };
    const first = now >= this.readyAt && isTimed(report) && this.isNear(before);
    if (last && face === this.face && this.continues(next)) this.made = [...this.made, next];
    else this.made = first ? [next] : [];
    this.face = face;
    this.readyAt = now + STILL_BEFORE_MS;
  }

  tilt(q: Quat, now: number): void {
    // Not while turning, and not once a scramble or a solve is under way.
    if (this.isOpen && !this.made.length && this.isNear(this.state)) this.tip.add(q, now);
  }

  /** A command, once it's certain. Next and again also close this, because something else will be on screen. */
  check(now: number): Command | null {
    if (!this.isOpen || this.dueAt === null || now < this.dueAt) return null;
    let command: Command | null = null;
    if (this.made.length === LENGTH) command = this.made[0].quarters === this.made[1].quarters ? 'next' : 'again';
    else if (!this.made.length && this.tip.check(now)) command = 'more';
    this.forget();
    if (!command || !this.commands.includes(command)) return null;
    if (command !== 'more') this.close();
    return command;
  }

  /** As it was at first, or with one side turned, as a miscount leaves it. Any further away, a scramble is under way. */
  private isNear(state: string): boolean {
    return state === this.home
      || FACES.some((face) => ([1, 2, 3] as const).some((quarters) => applyTurn(this.home!, { face, quarters }) === state));
  }

  private forget(): void {
    this.made = [];
    this.tip.reset();
  }

  private continues(next: Made): boolean {
    if (this.made.length >= LENGTH || next.gap > LONGEST_GAP_MS) return false;
    const all = [...this.made, next].map(({ quarters }) => quarters);
    return all.every((quarters) => quarters === all[0]) || all.every((quarters, i) => !i || quarters !== all[i - 1]);
  }
}

const isTimed = ({ localTime, cubeTime }: ReportedTurn): boolean => localTime !== null || cubeTime !== null;

/** Milliseconds between two turns. The cube's clock is better, unless it jumped back. */
function between(a: ReportedTurn, b: ReportedTurn): number {
  if (a.cubeTime !== null && b.cubeTime !== null && b.cubeTime >= a.cubeTime) return b.cubeTime - a.cubeTime;
  return a.localTime !== null && b.localTime !== null ? b.localTime - a.localTime : Infinity;
}
