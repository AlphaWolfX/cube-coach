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

  /** Whether `turn` is what's asked for now, or half of it. */
  expects(turn: Turn): boolean {
    const at = this.due(turn);
    return at !== null && this.after(at, turn) < distance(this.todo[at].quarters);
  }

  /**
   * Doing `turn` leaves its inverse to do first. That's taken off the turn that was due, but only if less
   * is left than before: turning the right side the wrong way is a mistake like any other.
   */
  follow(turn: Turn): void {
    const at = this.due(turn);
    if (at === null || (this.todo[at].step !== null && !this.expects(turn))) {
      this.todo.unshift({ ...invertTurn(turn), step: null });
      return;
    }
    const quarters = (this.todo[at].quarters + invertTurn(turn).quarters) % 4;
    if (quarters === 0) this.todo.splice(at, 1);
    else this.todo[at] = { ...this.todo[at], quarters: quarters as Turn['quarters'] };
    this.shorten();
  }

  /**
   * Turning on the wrong way can be quicker than going back: after two quarters the wrong way, one more
   * finishes a quarter turn. So a mistake and the turn that was due become one, where that leaves less to do.
   */
  private shorten(): void {
    const undo = this.todo.findIndex(({ step }) => step === null);
    if (undo < 0) return;
    const { face, quarters } = this.todo[undo];
    const other = this.todo.findIndex((turn, i) => i > undo && turn.face !== face && turn.face !== OPPOSITE[face]);
    const due = this.todo.findIndex((turn, i) => i > undo && turn.face === face && (other < 0 || i < other));
    if (due < 0) return;
    const left = (quarters + this.todo[due].quarters) % 4;
    if (distance(left) >= distance(quarters) + distance(this.todo[due].quarters)) return;
    if (left) this.todo[due] = { ...this.todo[due], quarters: left as Turn['quarters'] };
    else this.todo.splice(due, 1);
    this.todo.splice(undo, 1);
  }

  /** The place of the turn that's due on the same side. Opposite sides don't affect each other, so they can be done in either order. */
  private due({ face }: Turn): number | null {
    const [first, second] = this.todo;
    return first?.face === face ? 0 : first && second?.face === face && OPPOSITE[first.face] === face ? 1 : null;
  }

  /** How far the turn at `at` would still be after doing `turn`. */
  private after(at: number, turn: Turn): number { return distance(this.todo[at].quarters + invertTurn(turn).quarters); }
}

/** Quarter turns there are to do, the short way round. */
const distance = (quarters: number): number => [0, 1, 2, 1][quarters % 4];
