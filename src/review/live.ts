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
  /** How long it took. All of them, with what the current one has had so far, add up to the solve. */
  time: number | null;
}

/**
 * Follows a solve as it happens. It uses the same rules as the review, so the steps it ends
 * with are the ones the review shows. Once it's sure that something went wrong, what was a step becomes a mistake.
 */
export class LiveSteps {
  private readonly states: string[];
  private readonly facts: Facts[];
  private readonly turns: Turn[] = [];
  private readonly times: number[] = [];
  /** Those done so far, then the one being done. */
  steps: LiveStep[];

  constructor(start: string) {
    this.states = [start];
    this.facts = [factsOf(start)];
    this.steps = this.read();
  }

  /**
   * One turn as it came from the cube, at milliseconds after the first one. Give the cube's own
   * state as well if there is one: then a lost turn doesn't matter.
   */
  turn(turn: Turn, time: number, state = applyTurn(this.states[this.states.length - 1], turn)): readonly LiveStep[] {
    this.states.push(state);
    this.turns.push(turn);
    this.times.push(time);
    this.facts.push(factsOf(state));
    return (this.steps = this.read());
  }

  private read(): LiveStep[] {
    const { states, facts, turns, times } = this;
    const time = (turn: number) => (turn ? times[turn - 1] : 0);
    return split({ states, facts, turns, times }).map(({ looks: _, ...step }) => ({
      ...step, start: time(step.from), firstTurn: step.to > step.from ? times[step.from] : null,
      end: step.done ? time(step.to) : null, time: step.done ? time(step.to) - time(step.from) : null,
    }));
  }
}
