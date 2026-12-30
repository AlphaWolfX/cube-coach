import { batch, signal } from '@preact/signals';
import type { BorrowedPicture, CubePicture } from '../../app/picture';
import type { Idea, Walk } from '../../app/walks';
import { applyTurns, invertTurns, parseTurn } from '../../cube/state';

const TURN_MS = 750;
/** A long way round only has to look long. */
const MANY = 4;
const MANY_MS = 420;
/** Turns without a sentence are only there to get to the ones that have one. */
const PASSING_MS = 320;
const BACK_MS = 160;
const AFTER_MS = 700;
/** How far a turn that's only shown has begun, in quarter turns. */
const BEGUN = 0.35;
/** Time to read a sentence. The first half comes before anything moves. */
const readingMs = (text: string) => (text ? 900 + text.length * 45 : 0);

/** Swings round if these can't be seen from here. The centres don't matter: everyone knows where they are. */
export async function showPieces(cube: CubePicture, pieces: readonly string[]): Promise<void> {
  const moving = pieces.filter((piece) => piece.length > 1);
  if (moving.length && !cube.lookAt(moving)) await cube.peek(moving);
}

/** Plays walks on the cube, one after another, an idea at a time. */
export class Player {
  readonly walk = signal<Walk | null>(null);
  /** The turn that's being shown. Halfway between two if it's another turn that belongs there. */
  readonly at = signal(-1);
  /** The last thing that was said. */
  readonly text = signal('');
  private cube!: BorrowedPicture;
  private start = '';
  /** What was turned since `start`. */
  private done: string[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts up whenever something else is played. */
  private run = 0;

  /** `said` hears every sentence. */
  constructor(private readonly said: (text: string) => void) {}

  async play(walks: readonly Walk[], on: BorrowedPicture = this.cube): Promise<void> {
    const run = this.begin();
    if (on !== this.cube) [this.cube, this.start] = [on, ''];
    for (const walk of walks) {
      this.open(walk, walk.from);
      this.cube.setHold(walk.hold);
      this.cube.highlight({ pieces: walk.ideas[0].pieces });
      await this.goBack(walk);
      for (const idea of walk.ideas) {
        if (run !== this.run) return;
        if (idea.turns.length) this.at.value = idea.turns[0].at;
        await this.explain(idea);
        for (const { turn, at } of idea.turns) {
          if (run !== this.run) return;
          this.at.value = at;
          this.turn(turn);
          await this.wait(!idea.text ? PASSING_MS : idea.turns.length > MANY ? MANY_MS : TURN_MS);
        }
        if (run !== this.run) return;
        if (idea.instead) {
          // Between the turns they made: none of those is the one that's shown.
          this.at.value -= 0.5;
          this.begun(idea.instead);
        }
        if (idea.text) await this.wait(readingMs(idea.text) / 2 + AFTER_MS);
      }
      if (run !== this.run) return;
      this.at.value = walk.turns.length;
    }
  }

  /** Stops at one turn, just begun. */
  look(walk: Walk, at: number): void {
    this.begin();
    this.open(walk, at);
    this.jump(walk, at);
    const i = walk.ideas.findIndex(({ turns }) => turns.some((turn) => turn.at === at));
    this.text.value = walk.ideas.slice(0, i + 1).findLast(({ text }) => text)?.text ?? '';
    this.cube.setHold(walk.ideas[i]?.hold ?? walk.hold);
    this.begun(walk.turns[at]);
  }

  stop(): void { this.begin(); }

  private begin(): number {
    clearTimeout(this.timer);
    return ++this.run;
  }

  private open(walk: Walk, at: number): void {
    batch(() => {
      this.walk.value = walk;
      this.at.value = at;
      this.text.value = '';
    });
  }

  private turn(turn: string): void {
    this.cube.turn(parseTurn(turn));
    this.done.push(turn);
  }

  private jump({ start, turns }: Walk, at: number): void {
    this.start = start;
    this.done = turns.slice(0, at);
    this.cube.show(applyTurns(start, this.done.join(' ')));
  }

  /** Takes turns back until the cube is where this walk begins. */
  private async goBack(walk: Walk): Promise<void> {
    const { run } = this;
    if (walk.start !== this.start) return this.jump(walk, walk.from);
    const from = applyTurns(walk.start, walk.turns.slice(0, walk.from).join(' '));
    while (applyTurns(this.start, this.done.join(' ')) !== from) {
      const last = this.done.pop();
      if (!last) return this.jump(walk, walk.from);
      this.cube.turn(parseTurn(invertTurns(last)));
      await this.wait(BACK_MS);
      if (run !== this.run) return;
    }
  }

  private async explain({ text, pieces, hold }: Idea): Promise<void> {
    const { run } = this;
    this.cube.setHold(hold);
    this.cube.highlight({ pieces });
    if (!text) return;
    this.text.value = text;
    this.said(text);
    await showPieces(this.cube, pieces);
    if (run === this.run) await this.wait(readingMs(text) / 2);
  }

  private begun(text: string): void {
    const { face, quarters } = parseTurn(text);
    this.cube.setTurn(face, quarters === 3 ? -BEGUN : BEGUN);
  }

  private wait(ms: number): Promise<void> { return new Promise((done) => { this.timer = setTimeout(done, ms); }); }
}
