import { computed, signal } from '@preact/signals';
import { type SolveSteps, type StepKind, onFrame } from '../../ui';
import { type PretendSolve, pretendSolve, repeatable } from '../pretend';
import { parseTurn } from '../../cube/state';
import { LiveSteps } from '../../review';
import { FIRST_PACE, STEP_ORDER, timesOf } from '../steps';

export type Story = 'usual' | 'ahead' | 'behind' | 'skip' | 'dnf';
const SECONDS: Record<Story, number> = { usual: 50, ahead: 43, behind: 59, skip: 44, dnf: 52 };
const DNF_AT = 31_000;

export interface Moment { status: SolveSteps['status']; ends: readonly number[]; at: number }

/** Plays a pretend solve through the real steps, at any speed, as often as you like. */
export class Playback {
  readonly story = signal<Story>('usual');
  readonly speed = signal(1);
  readonly playing = signal(false);
  readonly solve = computed<PretendSolve>(() => pretendSolve(SECONDS[this.story.value], repeatable(7), this.story.value === 'skip'));
  readonly steps = signal<SolveSteps>(stepsAt({ status: 'ready', ends: [], at: 0 }));
  /** Milliseconds into the solve. */
  at = 0;
  /** Called for each turn, so a cube can follow. */
  turned: (turn: string) => void = () => {};
  restarted: (start: string) => void = () => {};

  private next = 0;
  private live = new LiveSteps(this.solve.peek().start);
  private stop: (() => void) | null = null;

  constructor() {
    this.story.subscribe(() => this.reset());
  }

  reset(): void {
    this.pause();
    this.at = this.next = 0;
    this.live = new LiveSteps(this.solve.peek().start);
    this.steps.value = stepsAt({ status: 'ready', ends: [], at: 0 });
    this.restarted(this.solve.peek().start);
  }

  play(): void {
    if (this.playing.peek()) return this.pause();
    if (this.steps.peek().status === 'done' || this.steps.peek().status === 'stopped') this.reset();
    this.playing.value = true;
    if (!this.at) this.show('solving');
    this.stop = onFrame((seconds) => this.advance(seconds * 1_000 * this.speed.peek()));
  }

  /** Jumps there at once, for screenshots. */
  skipTo(ms: number): void {
    this.reset();
    this.show('solving');
    this.advance(ms);
  }

  pause(): void {
    this.stop?.();
    this.stop = null;
    this.playing.value = false;
  }

  private advance(ms: number): void {
    this.at += ms;
    const { turns } = this.solve.peek();
    const done = () => this.live.steps.filter((step) => step.done).length;
    const before = done();
    while (turns[this.next] && turns[this.next].at <= this.at) {
      const { turn, at } = turns[this.next++];
      this.live.turn(parseTurn(turn), at);
      this.turned(turn);
    }
    const over = this.next === turns.length;
    const stopped = this.story.peek() === 'dnf' && this.at >= DNF_AT;
    if (over) this.at = turns[turns.length - 1].at;
    if (over || stopped) {
      this.pause();
      this.show(over ? 'done' : 'stopped');
    } else if (done() !== before) this.show('solving');
  }

  private show(status: SolveSteps['status']): void {
    this.steps.value = { status, steps: timesOf(this.live.steps, FIRST_PACE), elapsed: () => this.at };
  }
}

/** One moment of a solve, standing still. */
export const stepsAt = (moment: Moment): SolveSteps => stepsOf(moment, STEP_ORDER);
/** The same with a mistake in this place. */
export const withMistake = (moment: Moment, place: number): SolveSteps => stepsOf(moment, STEP_ORDER.toSpliced(place, 0, 'mistake'));

function stepsOf({ status, ends, at }: Moment, kinds: readonly StepKind[]): SolveSteps {
  const begun = kinds.slice(0, ends.length + 1).map((kind, i) => ({ kind, time: i < ends.length ? ends[i] - (ends[i - 1] ?? 0) : null }));
  return { status, steps: timesOf(begun, FIRST_PACE), elapsed: () => at };
}
