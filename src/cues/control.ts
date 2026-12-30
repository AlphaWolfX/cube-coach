import { type Turn, applyTurn, parseTurn } from '../cube/state';
import { type Quat, TipOver } from './tip';

/**
 * next: any side turned four times the same way.
 * again: any side back and forth, twice.
 * more: the cube tipped over and back.
 * Each leaves the cube exactly as it was.
 */
export type Command = 'next' | 'again' | 'more';

/** Show one at a time, and stop once that command has been used. */
export const HINTS: Record<Command, string> = {
  next: 'Turn any side four times for the next one.',
  again: 'Turn any side back and forth twice to go again.',
  more: 'Tip the cube over and back to see why.',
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
/** The hands must have stopped before a command... */
const STILL_BEFORE_MS = 500;
const LONGEST_GAP_MS = 800;
/** ...and after it. This is what tells a command from fidgeting. */
const STILL_AFTER_MS = 400;
/** Bluetooth can deliver a turn this much later than the one before it. */
const DELIVERY_MS = 200;

interface Made { quarters: Turn['quarters']; report: ReportedTurn; arrived: number }

/**
 * Lets the cube work the app while both hands are on it.
 *
 * Open it only while something finished is on screen: a solve, a drill, a step of a lesson.
 * It has no timers of its own. Call `check` at `dueAt`.
 */
export class CubeControl {
  /** The cube when this was opened. Commands start and end here. */
  private home: string | null = null;
  private state = '';
  private commands: readonly Command[] = [];
  private stillSince = 0;
  private face = '';
  private made: Made[] = [];
  private readonly tip = new TipOver();

  get isOpen(): boolean { return this.home !== null; }

  /** True while the last few turns could still become a command. */
  get possible(): boolean { return this.made.length > 0; }

  get dueAt(): number | null {
    const last = this.made[this.made.length - 1];
    if (last) return last.arrived + (this.made.length === LENGTH ? STILL_AFTER_MS : LONGEST_GAP_MS + DELIVERY_MS);
    return this.tip.dueAt;
  }

  open(state: string, now: number, commands: readonly Command[] = ['next', 'again', 'more']): void {
    this.home = this.state = state;
    this.commands = commands;
    this.stillSince = now;
    this.made = [];
    this.tip.reset();
  }

  close(): void {
    this.home = null;
    this.made = [];
    this.tip.reset();
  }

  /** The cube's state was read again. If it isn't what it was, nothing here can be trusted. */
  correct(state: string): void { if (state !== this.state) this.close(); }

  turn(report: ReportedTurn, now: number): void {
    if (this.home === null) return;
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
    const next = { quarters, report, arrived: now };
    const starts = before === this.home && now - this.stillSince >= STILL_BEFORE_MS && isTimed(report);
    if (this.made.length && face === this.face && this.continues(next)) this.made = [...this.made, next];
    else this.made = starts ? [next] : [];
    this.face = face;
    this.stillSince = now;
  }

  tilt(q: Quat, now: number): void {
    // Not while turning, and not once a scramble or a solve is under way.
    if (this.home !== null && this.state === this.home && !this.made.length) this.tip.add(q, now);
  }

  /** A command, once it's certain. That also closes this, so that it can't happen twice. */
  check(now: number): Command | null {
    if (this.home === null || this.dueAt === null || now < this.dueAt) return null;
    let command: Command | null = null;
    if (this.made.length === LENGTH) command = this.made[0].quarters === this.made[1].quarters ? 'next' : 'again';
    else if (!this.made.length && this.tip.check(now)) command = 'more';
    if (command && this.commands.includes(command)) this.close();
    else {
      this.made = [];
      this.tip.reset();
      command = null;
    }
    return command;
  }

  private continues(next: Made): boolean {
    const { made } = this;
    if (made.length >= LENGTH || !(gap(made[made.length - 1].report, next.report) <= LONGEST_GAP_MS)) return false;
    const all = [...made, next].map(({ quarters }) => quarters);
    return all.every((quarters) => quarters === all[0]) || all.every((quarters, i) => !i || quarters !== all[i - 1]);
  }
}

const isTimed = ({ localTime, cubeTime }: ReportedTurn): boolean => localTime !== null || cubeTime !== null;

/** Milliseconds between two turns. The cube's clock is better, unless it jumped back. */
function gap(a: ReportedTurn, b: ReportedTurn): number {
  if (a.cubeTime !== null && b.cubeTime !== null && b.cubeTime >= a.cubeTime) return b.cubeTime - a.cubeTime;
  return a.localTime !== null && b.localTime !== null ? b.localTime - a.localTime : Infinity;
}
