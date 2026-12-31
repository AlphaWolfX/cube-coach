import type { Hold } from '../cube/hold';
import { type Face, type NextTurn, SOLVED, type Turn, applyTurn } from '../cube/state';
import type { StageCube } from '../ui';
import type { Highlight, Quat, Unshown } from '../view3d';

/** What the 3D cube can be told. Turns and states are in cube names. Pieces are named as in src/view3d: `UB` is the white-blue edge. */
export interface CubePicture {
  /** Jump straight to a state. */
  show(state: string): void;
  /** `ms` is how long it takes to see. Left out, it's as quick as the hands. */
  turn(turn: Turn, ms?: number): void;
  /** Holds a layer part of the way through a turn: 1 is a clockwise quarter. 0, `show` and `turn` put it back. The one opposite can be held too. */
  setTurn(face: Face, progress: number): void;
  /** How the cube is held, as Orientation gives it. */
  hold(orientation: Quat): void;
  /** Turns the whole cube so that these sides are up and in front, for an example that no one is holding. */
  setHold(hold: Hold): void;
  /** Shows which turn to make next, or none. `wrong` if it only undoes a mistake. Call it again after each turn. */
  next(turn: NextTurn | null, wrong?: boolean, unshown?: Unshown): void;
  /** Keeps these pieces in colour and turns all others black. Null brings every colour back. */
  highlight(highlight: Highlight | null): void;
  /**
   * Looks from whichever side shows these pieces better, or from the usual one with null. False if some stay hidden: then `peek`.
   * With `keep`, what's marked stays in view by itself from then on: a mark at the back or underneath is looked at from
   * further round until a turn or a tilt of the real cube shows it, and nothing has to peek.
   */
  lookAt(pieces: readonly string[] | null, colour?: Face, keep?: boolean): boolean;
  /** Swings round for a moment to show hidden pieces, or the whole far side. Resolves once it's back, or cut short. */
  peek(pieces?: readonly string[]): Promise<void>;
}

/** What draws the cube. `rest` stops it while it can't be seen. */
export interface DrawnCube extends CubePicture { rest?(resting: boolean): void }

/** Remembers what it was told, so it can be shown again after someone else had the picture. */
class Remembered implements CubePicture {
  private parts: [face: Face, progress: number][] = [];
  /** The turn being asked for. */
  coming: NextTurn | null = null;
  private wrong = false;
  private unshown: Unshown = {};
  private lit: Highlight | null = null;
  private looking: { pieces: readonly string[] | null; colour?: Face; keep?: boolean } = { pieces: null };
  constructor(private readonly view: () => CubePicture | null, private state = SOLVED, private held: Quat | Hold | null = null) {}

  show(state: string): void { this.state = state; this.parts = []; this.view()?.show(state); }
  turn(turn: Turn, ms?: number): void { this.state = applyTurn(this.state, turn); this.parts = []; this.view()?.turn(turn, ms); }
  setTurn(face: Face, progress: number): void {
    this.parts = [...this.parts.filter(([side]) => side !== face), [face, progress]];
    this.view()?.setTurn(face, progress);
  }
  hold(orientation: Quat): void { this.held = orientation; this.view()?.hold(orientation); }
  setHold(hold: Hold): void { this.held = hold; this.view()?.setHold(hold); }
  /** `unshown`: what to expect of the hands without an arrow for it: a turn that's due but isn't shown, or that a slice is likely. */
  next(turn: NextTurn | null, wrong = false, unshown: Unshown = {}): void { this.coming = turn; this.wrong = wrong; this.unshown = unshown; this.view()?.next(turn, wrong, unshown); }
  highlight(highlight: Highlight | null): void { this.lit = highlight; this.view()?.highlight(highlight); }
  lookAt(pieces: readonly string[] | null, colour?: Face, keep?: boolean): boolean {
    this.looking = { pieces, colour, keep };
    return this.view()?.lookAt(pieces, colour, keep) ?? true;
  }
  peek(pieces?: readonly string[]): Promise<void> { return this.view()?.peek(pieces) ?? Promise.resolve(); }

  /** Shows the same cube as this, held the same way, with nothing marked on it. */
  another(view: () => CubePicture | null): Remembered { return new Remembered(view, this.state, this.held); }

  /** Shows it all again. A page that has only just got the picture goes on with the cube that's there. */
  again(cube = true): void {
    const view = this.view();
    if (!view) return;
    if (cube) {
      view.show(this.state);
      for (const part of this.parts) view.setTurn(...part);
      if (this.held) 'up' in this.held ? view.setHold(this.held) : view.hold(this.held);
    }
    view.next(this.coming, this.wrong, this.unshown);
    view.highlight(this.lit);
    view.lookAt(this.looking.pieces, this.looking.colour, this.looking.keep);
  }
}

/** A page's own use of the 3D cube, until it's released. */
export interface BorrowedPicture extends CubePicture { release(): void }

/**
 * The one 3D cube on screen. It shows the real cube, unless a page borrows it to show
 * something else, such as a replay or an example. A borrower starts with the cube as it is
 * and nothing marked, and whatever it changed is gone once it's released.
 */
export class Picture implements StageCube {
  /** What the real cube does. */
  readonly live: CubePicture & Readonly<Pick<Remembered, 'coming'>>;
  private view: DrawnCube | null = null;
  private readonly users: Remembered[] = [];

  /** `reach` says how far the cube comes in its square: see StageCube. */
  constructor(private readonly draw: (host: HTMLElement) => DrawnCube, readonly reach: number) {
    this.live = this.add((view) => new Remembered(view));
  }

  attach(host: HTMLElement): void {
    this.view = this.draw(host);
    this.top.again();
  }

  rest(resting: boolean): void { this.view?.rest?.(resting); }

  borrow(): BorrowedPicture {
    const below = this.top;
    const user = this.add((view) => below.another(view));
    user.again(false);
    return Object.assign(user, {
      release: () => {
        const wasTop = this.top === user;
        this.users.splice(this.users.indexOf(user), 1);
        if (wasTop) this.top.again();
      },
    });
  }

  private get top(): Remembered { return this.users[this.users.length - 1]; }

  private add(make: (view: () => CubePicture | null) => Remembered): Remembered {
    const user: Remembered = make(() => (this.top === user ? this.view : null));
    this.users.push(user);
    return user;
  }
}
