import { batch, signal } from '@preact/signals';
import type { AlgStep, Hold } from '../cube/hold';
import { type Turn, applyTurn, invertTurn } from '../cube/state';
import type { BorrowedPicture, CubePicture } from './picture';
import { type Idea, type Walk, countIn, turnsIn } from './walks';

/** A few turns, slow enough to think along. More of them are one movement. */
const TURN_MS = 750;
const FEW = 4;
const FLOWING_MS = 520;
/** Turns that are only there to get to the one that matters. */
const PASSING_MS = 320;
const HALF_TURN = 1.3;
/** How much of its time a turn is moving. The rest is for seeing what it did. */
const MOVING = 0.62;
/** Taking turns back doesn't take longer than this, however many there are. */
const BACK_MS = 160;
const ALL_BACK_MS = 1_000;
/** For the lights to change and the eye to find them, and between two parts of an algorithm. */
const BREATH_MS = 450;
const AFTER_MS = 700;
/** The solved cube stays this long before it's the case again. */
const END_MS = 1_800;
/** How far a turn that's only shown has begun, in quarter turns. */
const BEGUN = 0.35;
/** Time to read a sentence. The first half comes before anything moves. */
const readingMs = (text: string) => (text ? 900 + text.length * 45 : 0);

/** Looks from where these show best, and swings round if that isn't enough. */
export async function showPieces(cube: CubePicture, pieces: readonly string[], colour?: Turn['face']): Promise<void> {
  if (!cube.lookAt(pieces.length ? pieces : null, colour)) await cube.peek(pieces);
}

/** What an idea is about, or one of its turns. */
interface Moment {
  walk: Walk;
  idea: Idea;
  step?: AlgStep;
  /** Its place among the turns of the walk. */
  at: number;
  /** What was turned since the start of the walk, and how it's held now. */
  made: readonly Turn[];
  hold: Hold;
  /** The last sentence there was. */
  text: string;
  ms: number;
  isLast: boolean;
  /** Only there to get to the next idea that has something to say. */
  isPassing: boolean;
}

/** `flows`: an algorithm as it's done, with a breath between its pieces. What there is to say about them can be read beside it. */
function momentsOf(walk: Walk, flows = false): Moment[] {
  let made = walk.before.flatMap(({ turns }) => turns);
  let hold = walk.before.at(-1)?.hold ?? walk.hold;
  let at = walk.before.length;
  let text = '';
  return walk.ideas.flatMap((idea, i) => {
    text = idea.text || text;
    const isPassing = !idea.text && walk.ideas.slice(i + 1).some((later) => later.text);
    const pace = isPassing ? PASSING_MS : !flows && idea.text && idea.turns.length <= FEW ? TURN_MS : FLOWING_MS;
    const moment = { walk, idea, text, ms: 0, isPassing };
    return [
      { ...moment, at, made, hold, isLast: !idea.turns.length },
      ...idea.turns.map((step, k) => {
        const now = { ...moment, step, at, made, hold, ms: step.text.endsWith('2') ? pace * HALF_TURN : pace, isLast: k === idea.turns.length - 1 };
        [made, hold, at] = [[...made, ...step.turns], step.hold, at + 1];
        return now;
      }),
    ];
  });
}

/** What an arrow can show: one side, turned on its own. */
const plainTurn = (step?: AlgStep): Turn | null => (step?.turns.length === 1 && /^[URFDLB]/.test(step.text) ? step.turns[0] : null);

const isSame = (a: Turn, b: Turn) => a.face === b.face && a.quarters === b.quarters;

/** Plays walks on the cube, an idea at a time. */
export class Player {
  readonly walk = signal<Walk | null>(null);
  /**
   * The turn that's being shown, counted over the whole walk, or -1 while it only shows how it begins. Halfway
   * between two if it's another turn that belongs there.
   */
  readonly at = signal(-1);
  /** The sentence that goes with it. */
  readonly text = signal('');
  readonly playing = signal(false);

  private cube!: BorrowedPicture;
  private moments: Moment[] = [];
  /** The moment that comes next. */
  private next = 0;
  /** It goes back to its beginning by itself. */
  private returns = false;
  /** It waits before each idea. */
  private guides = false;
  /** With `guide`: the moment it opened on. */
  private opening = 0;
  /** With `guide`: what they did themselves. An arrow there would tell them to do it again. */
  private own: Walk | null = null;
  private idea: Idea | null = null;
  /** What the cube on screen shows: a cube, and what was turned since. */
  private start = '';
  private made: readonly Turn[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Counts up whenever something else is played. */
  private run = 0;

  /** `speed` makes the turns quicker or slower than usual, but never the reading. */
  constructor(private readonly speed: () => number = () => 1) {}

  /** The cube to play on. Call it first, and again whenever it's another one. */
  on(cube: BorrowedPicture): void { [this.cube, this.start, this.idea] = [cube, '', null]; }

  /** Plays these one after another. */
  play(walks: readonly Walk[]): void {
    this.returns = this.guides = false;
    this.moments = walks.flatMap((walk) => momentsOf(walk));
    void this.go(0);
  }

  /**
   * Opens on the first thing there is to say: the cube as it was then, what it's about in colour, and an arrow for the
   * turn. Nothing moves until `toggle`, and that plays one idea at a time. `own` is the one of these they did themselves.
   */
  guide(walks: readonly Walk[], own: Walk | null = null): void {
    this.returns = false;
    this.guides = true;
    this.own = own;
    this.moments = walks.flatMap((walk) => momentsOf(walk));
    this.opening = Math.max(0, this.moments.findIndex(({ step, idea }) => !step && idea.text));
    this.jump(this.moments[this.opening]);
    this.settle(this.opening);
  }

  /** Plays this idea, and waits before the next one. After the last it begins again. */
  private forward(): void {
    const { moments } = this;
    const isOver = this.next >= moments.length;
    const from = isOver ? this.opening : this.next;
    const end = moments.findIndex(({ step, isPassing }, i) => i > from && !step && !isPassing);
    // They've read how it begins.
    void this.go(isOver || moments[from].step ? from : from + 1, end < 0 ? moments.length : end);
  }

  /** Shows how this one begins, and comes back to that after it was played. */
  open(walk: Walk): void {
    this.guides = false;
    this.returns = true;
    this.moments = momentsOf(walk, true);
    this.rest();
  }

  /** Plays on from where it is, or stops there. */
  toggle(): void {
    const { next: now, moments } = this;
    if (this.playing.peek()) {
      // The idea was over already, or hadn't begun.
      return this.guides && !(moments[now]?.step || moments[now]?.isPassing) ? this.settle(now) : this.stop();
    }
    if (this.guides) return this.forward();
    const { next, moments: { length } } = this;
    // What it begins with was in view all the time.
    void this.go(next >= length ? 0 : !next && this.at.peek() < 0 ? 1 : next);
  }

  /** Plays from this turn to the end of its idea. */
  look(at: number): void {
    const turn = this.moments.findIndex(({ walk, step, at: own }) => step && own === at && walk === this.walk.peek());
    const { idea } = this.moments[turn];
    void this.go(idea.turns[0] === this.moments[turn].step ? turn - 1 : turn, this.moments.findLastIndex((one) => one.idea === idea) + 1);
  }

  stop(): void { this.begin(false); }

  private begin(playing: boolean): number {
    clearTimeout(this.timer);
    this.playing.value = playing;
    return ++this.run;
  }

  private rest(): void {
    this.begin(false);
    const [first] = this.moments;
    this.next = 0;
    this.jump(first);
    this.enter(first);
    this.at.value = -1;
    this.cube.lookAt(first.idea.about, first.idea.lit.colour);
  }

  /** Waits before this idea, or at the very end. */
  private settle(next: number): void {
    this.begin(false);
    this.next = next;
    if (next >= this.moments.length) {
      const last = this.moments[next - 1];
      this.enter(last);
      this.cube.setHold(last.step?.hold ?? last.hold);
      this.at.value = countIn(last.walk);
      return;
    }
    const moment = this.moments[next];
    const { idea: { text, about, lit, turns, instead }, walk } = moment;
    if (walk !== this.walk.peek()) this.jump(moment);
    this.enter(moment);
    // The parts of an algorithm share a sentence. Anything else that has none isn't what the last one was about.
    if (!text && lit !== this.moments[next - 1]?.idea.lit) this.text.value = '';
    this.point(instead ?? (walk === this.own ? null : plainTurn(turns[0])));
    void showPieces(this.cube, about, lit.colour);
  }

  private point(turn: Turn | null): void {
    if (turn || this.isPointing) this.cube.next(turn);
    this.isPointing = !!turn;
  }
  private isPointing = false;

  private async go(from: number, end = this.moments.length): Promise<void> {
    const run = this.begin(true);
    this.point(null);
    for (let i = from; i < end; i++) {
      this.next = i;
      const moment = this.moments[i];
      this.enter(moment);
      if (i === from || moment.walk !== this.moments[i - 1].walk) await this.bring(moment);
      if (moment.step) {
        this.next = i + 1;
        await this.turn(moment.step, moment.ms);
      } else await this.explain(moment);
      if (run !== this.run) return;
      if (moment.isLast) await this.finish(moment.idea);
    }
    if (this.guides) return this.settle(end);
    this.next = end;
    this.playing.value = false;
    if (end < this.moments.length) return;
    this.at.value = countIn(this.moments[end - 1].walk);
    if (this.returns) this.timer = setTimeout(() => this.rest(), END_MS);
  }

  private enter({ walk, idea, text, at, hold }: Moment): void {
    batch(() => {
      this.walk.value = walk;
      this.text.value = text;
      this.at.value = at;
    });
    this.cube.setHold(hold);
    if (idea !== this.idea) this.cube.highlight(idea.lit);
    this.idea = idea;
  }

  private async explain({ idea: { text, about, lit } }: Moment): Promise<void> {
    const { run } = this;
    await showPieces(this.cube, about, lit.colour);
    if (run === this.run) await this.wait(Math.max(BREATH_MS, readingMs(text) / 2));
  }

  private async turn({ turns, hold }: AlgStep, usual: number): Promise<void> {
    const ms = usual / this.speed();
    for (const turn of turns) this.cube.turn(turn, ms * MOVING);
    this.cube.setHold(hold);
    this.made = [...this.made, ...turns];
    await this.wait(ms);
  }

  private async finish({ text, instead }: Idea): Promise<void> {
    if (instead) {
      // Between the turns they made: none of those is the one that's shown.
      this.at.value -= 0.5;
      this.cube.setTurn(instead.face, instead.quarters === 3 ? -BEGUN : BEGUN);
    }
    if (this.returns) return this.wait(BREATH_MS);
    // When it waits anyway, there's time to read then.
    if (text || this.guides) await this.wait(this.guides ? AFTER_MS : readingMs(text) / 2 + AFTER_MS);
  }

  private jump({ walk, made }: Moment): void {
    [this.start, this.made] = [walk.start, made];
    this.cube.show(made.reduce(applyTurn, walk.start));
  }

  /** Takes turns back until the cube is where this begins, if that's all it needs. */
  private async bring(moment: Moment): Promise<void> {
    const { made, walk } = moment;
    if (walk.start !== this.start || !made.every((turn, i) => this.made[i] && isSame(turn, this.made[i]))) return this.jump(moment);
    const back = this.made.slice(made.length).toReversed();
    const ms = Math.min(BACK_MS, ALL_BACK_MS / back.length);
    for (const turn of back) {
      this.cube.turn(invertTurn(turn), ms);
      this.made = this.made.slice(0, -1);
      await this.wait(ms);
    }
    // Puts back a turn that was only begun.
    if (!back.length) this.cube.show(made.reduce(applyTurn, walk.start));
  }

  private wait(ms: number): Promise<void> { return new Promise((done) => { this.timer = setTimeout(done, ms); }); }
}
