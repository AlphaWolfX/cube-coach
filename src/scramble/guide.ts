import { type Face, type Turn, invertTurn, parseTurns } from '../cube/state';

const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };

/** A turn still to do. `step` is its place in the scramble, or null if it only undoes a wrong turn. */
export interface Todo extends Turn { step: number | null }

/** Follows a scramble turn by turn. After a wrong turn it says how to get back on track. */
export class ScrambleGuide {
  readonly steps: readonly Turn[];
  todo: Todo[];

  constructor(turns: string) {
    this.steps = parseTurns(turns);
    this.todo = this.steps.map((turn, step) => ({ ...turn, step }));
  }

  get done(): boolean { return this.todo.length === 0; }

  /** How many wrong turns are waiting to be undone. */
  get wrong(): number { return this.todo.filter((turn) => turn.step === null).length; }

  /** Doing `turn` leaves its inverse to do first, which cancels against the turn that was due. */
  follow(turn: Turn): void {
    const undo = invertTurn(turn);
    const [first, second] = this.todo;
    // Opposite sides don't affect each other, so they can be done in either order.
    const match = first?.face === undo.face ? 0
      : first && second?.face === undo.face && OPPOSITE[first.face] === undo.face ? 1 : -1;
    if (match < 0) {
      this.todo.unshift({ ...undo, step: null });
      return;
    }
    const quarters = (this.todo[match].quarters + undo.quarters) % 4;
    if (quarters === 0) this.todo.splice(match, 1);
    else this.todo[match] = { ...this.todo[match], quarters: quarters as Turn['quarters'] };
  }
}
