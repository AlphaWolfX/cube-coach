import type { Quaternion } from 'three';
import { SOLVED, type Turn, applyTurn } from '../cube/state';
import type { StageCube } from '../ui';

/** What the 3D cube can be told. Turns and states are in cube names. */
export interface CubePicture {
  /** Jump straight to a state. */
  show(state: string): void;
  turn(turn: Turn): void;
  /** How the cube is held, as Orientation gives it. */
  hold(orientation: Quaternion): void;
  /** Shows which turn to make next, or none. `wrong` if it only undoes a mistake. Call it again after each turn. */
  next?(turn: Turn | null, wrong?: boolean): void;
}

/** What draws the cube. `rest` stops it while it can't be seen. */
export interface DrawnCube extends CubePicture { rest?(resting: boolean): void }

/** Remembers what it was told, so it can be shown again after someone else had the picture. */
class Remembered implements CubePicture {
  private state = SOLVED;
  private held: Quaternion | null = null;
  private coming: Turn | null = null;
  private wrong = false;
  constructor(private readonly view: () => CubePicture | null) {}

  show(state: string): void { this.state = state; this.view()?.show(state); }
  turn(turn: Turn): void { this.state = applyTurn(this.state, turn); this.view()?.turn(turn); }
  next(turn: Turn | null, wrong = false): void { this.coming = turn; this.wrong = wrong; this.view()?.next?.(turn, wrong); }
  hold(orientation: Quaternion): void { this.held = orientation; this.view()?.hold(orientation); }
  again(): void {
    this.view()?.show(this.state);
    if (this.held) this.view()?.hold(this.held);
    this.view()?.next?.(this.coming, this.wrong);
  }
}

/** A page's own use of the 3D cube, until it's released. */
export interface BorrowedPicture extends Required<CubePicture> { release(): void }

/**
 * The one 3D cube on screen. It shows the real cube, unless a page borrows it to show
 * something else, such as a replay or an example.
 */
export class Picture implements StageCube {
  /** What the real cube does. */
  readonly live: Required<CubePicture>;
  private view: DrawnCube | null = null;
  private readonly users: Remembered[] = [];

  /** `share` and `middle` say where in its square the cube is drawn: see StageCube. */
  constructor(private readonly draw: (host: HTMLElement) => DrawnCube, readonly share: number, readonly middle?: { x: number; y: number }) {
    this.live = this.add();
  }

  attach(host: HTMLElement): void {
    this.view = this.draw(host);
    this.top.again();
  }

  rest(resting: boolean): void { this.view?.rest?.(resting); }

  borrow(): BorrowedPicture {
    const user = this.add();
    return Object.assign(user, {
      release: () => {
        const wasTop = this.top === user;
        this.users.splice(this.users.indexOf(user), 1);
        if (wasTop) this.top.again();
      },
    });
  }

  private get top(): Remembered { return this.users[this.users.length - 1]; }

  private add(): Remembered {
    const user: Remembered = new Remembered(() => (this.top === user ? this.view : null));
    this.users.push(user);
    return user;
  }
}
