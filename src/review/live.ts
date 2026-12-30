import { type Turn, applyTurn } from '../cube/state';
import { type Facts, factsOf } from './facts';
import { type StepSpan, split } from './split';

export interface LiveStep extends Omit<StepSpan, 'looks'> {
  /** Milliseconds after the first turn of the solve. */
  start: number;
  /** When its own first turn arrived. Null until then. */
  firstTurn: number | null;
  /** Null while it's being done. */
  end: number | null;
}

/**
 * Follows a solve as it happens. It uses the same rules as the review, so the steps it ends
 * with are the ones the review shows. Taking a finished pair out again reopens it.
 */
export class LiveSteps {
  private state: string;
  private readonly facts: Facts[];
  private readonly turns: Turn[] = [];
  private readonly times: number[] = [];
  /** Those done so far, then the one being done. */
  steps: LiveStep[];

  constructor(start: string) {
    this.state = start;
    this.facts = [factsOf(start)];
    this.steps = this.read();
  }

  /**
   * One turn as it came from the cube, at milliseconds after the first one. Give the cube's own
   * state as well if there is one: then a lost turn doesn't matter.
   */
  turn(turn: Turn, time: number, state = applyTurn(this.state, turn)): readonly LiveStep[] {
    this.state = state;
    this.turns.push(turn);
    this.times.push(time);
    this.facts.push(factsOf(state));
    return (this.steps = this.read());
  }

  private read(): LiveStep[] {
    const time = (turns: number) => (turns ? this.times[turns - 1] : 0);
    return split(this.facts, this.turns).map(({ looks: _, ...step }) => ({
      ...step, start: time(step.from), firstTurn: step.to > step.from ? this.times[step.from] : null, end: step.done ? time(step.to) : null,
    }));
  }
}
