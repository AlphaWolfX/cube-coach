import { type ReadonlySignal, type Signal, batch, computed, effect, signal, untracked } from '@preact/signals';
import type { App } from '../../app/app';
import type { CubeListener } from '../../app/link';
import type { Practice } from '../../app/practice';
import type { Training } from '../../app/training';
import type { Idea, Plan, Story, Walk } from '../../app/walks';
import type { CubeMove } from '../../bluetooth/session';
import { type Hold, SOLVING_HOLD, heldText } from '../../cube/hold';
import { parseTurn } from '../../cube/state';
import type { Attempt, ItemId, Made, NextTask } from '../../training';

export interface CoachedOptions {
  app: Pick<App, 'link'>;
  training: Training;
  next: NextTask;
  /** What to keep in colour for the one that starts here, and before anything is set up. */
  pieces: (item: ItemId, start: string) => readonly string[];
  before?: readonly string[];
  /** The best way to do it from a cube. Without it there are no hints. */
  plan?: (item: ItemId, state: string, hold: Hold) => Promise<Plan | null>;
  /** Null if there's nothing to say about it. */
  story?: (made: Made, hold: Hold) => Promise<Story | null>;
}

type Hint = Pick<Idea, 'text' | 'pieces'>;

/** Practice with a coach beside it: hints before, a sentence for every turn that's shown, and a look back afterwards. */
export class Coached implements CubeListener {
  readonly hold = SOLVING_HOLD;
  readonly practice: Practice;
  /** The last go, looked back on. It stays until the next one is begun. */
  readonly story = signal<Story | null>(null);
  /** The last go itself, for as long. */
  readonly last = signal<Attempt | null>(null);
  /** What to play of it. While there's a story and `practice.stays`, it has the screen to itself. */
  readonly walks = signal<readonly Walk[]>([]);
  /** What this one is about, in colour. */
  readonly pieces: Signal<readonly string[]>;
  /** The turns of this go as they were called when they were made, and how many it takes. */
  readonly made = signal<readonly string[]>([]);
  readonly needed = signal(0);
  /** The last hint that was asked for. */
  readonly hint = computed<Hint | null>(() => {
    const { list, given } = this.hints.value;
    return list[given - 1] ?? null;
  });
  /** What the next hint is: only the turns are left once there are no more words. Null if they're shown already. */
  readonly nextHint = computed(() => {
    const { list, given } = this.hints.value;
    return this.practice.hint.value.length || !this.options.plan ? null : given === list.length && given ? 'The turns' : given ? 'The idea' : 'Hint';
  });
  /** What the turn that's shown is for. */
  readonly reason: ReadonlySignal<string>;

  private readonly hints = signal<{ state: string; list: readonly Hint[]; given: number }>({ state: '', list: [], given: 0 });
  private readonly asked = new Map<string, Promise<Plan | null>>();
  /** What came of it. */
  private readonly plans = new Map<string, Plan>();

  constructor(private readonly options: CoachedOptions) {
    this.pieces = signal(options.before ?? []);
    this.practice = options.training.practise({
      next: options.next, patient: true,
      coach: {
        prepare: async (item, state) => {
          const isNext = this.practice.phase.peek() === 'preparing';
          if (isNext) this.forget();
          const pieces = isNext && options.pieces(item, state);
          const plan = await this.planFor(item, state);
          if (!pieces) return;
          this.pieces.value = pieces;
          this.needed.value = plan?.walk.turns.length ?? 0;
        },
        solutions: (_, state) => {
          const plan = this.plans.get(state);
          return plan ? [heldText(SOLVING_HOLD, plan.walk.turns.join(' '))] : [];
        },
      },
    });
    const { practice } = this;
    practice.leave = () => practice.skip();
    practice.more = () => {
      const better = this.story.peek()?.better;
      if (better) this.look(better);
    };
    this.reason = computed(() => this.reasonFor(practice.hint.value.map(({ text, wrong }) => (wrong ? '' : text))));
    effect(() => {
      const last = practice.last.value;
      if (last) untracked(() => void this.lookBack(last));
    });
    effect(() => { if (practice.phase.value === 'preparing') untracked(() => this.close()); });
  }

  /** Plays one part of the last go, and leaves everything else until they've seen it. */
  look(walk: Walk): void {
    batch(() => {
      this.practice.stays.value = true;
      this.walks.value = [walk];
    });
  }

  /** Gives away a little more each time: what to look at, the idea, and then the turns. */
  async giveHint(): Promise<void> {
    const { task } = this.practice;
    const state = this.options.app.link.state.peek();
    if (!task.peek()) return;
    if (this.hints.peek().state !== state) {
      const plan = await this.planFor(task.peek()!.item, state);
      if (this.options.app.link.state.peek() !== state || !plan) return;
      // A sentence is only true for its own turns, so a later one wouldn't do.
      this.hints.value = { state, list: [plan.look, plan.walk.ideas[0]].filter((hint) => hint?.text) as Hint[], given: 0 };
    }
    const { list, given } = this.hints.peek();
    if (given < list.length) this.hints.value = { state, list, given: given + 1 };
    else await this.practice.show();
  }

  cubeState(state: string): void { this.practice.cubeState(state); }
  cubeTurn(move: CubeMove): void {
    const { link } = this.options.app;
    const phase = this.practice.phase.peek();
    if (phase === 'setup' && this.isAsAsked(move)) this.close(true);
    if (phase === 'ready' || phase === 'turning') {
      const before = phase === 'ready' ? [] : this.made.peek();
      const turn = heldText(link.hold.peek() ?? link.asked.peek(), move.turn);
      this.made.value = before.at(-1) === turn ? [...before.slice(0, -1), `${turn[0]}2`] : [...before, turn];
      if (!this.practice.hint.peek().length) this.hints.value = { state: '', list: [], given: 0 };
    }
    this.practice.cubeTurn(move);
  }
  cubeTilt(): void {}
  cubeGone(): void { this.practice.cubeGone(); }

  /** The next one is about to be set up, or has been `begun`. A good result stays in view until then. */
  private close(begun = false): void {
    batch(() => {
      if (begun || this.practice.stays.peek()) this.story.value = this.last.value = null;
      this.walks.value = [];
      this.practice.stays.value = false;
    });
  }

  private isAsAsked({ turn }: CubeMove): boolean {
    const asked = parseTurn(this.practice.setup.peek()[0].text);
    const { face, quarters } = parseTurn(turn);
    return face === asked.face && (quarters === asked.quarters || asked.quarters === 2);
  }

  private forget(): void {
    this.asked.clear();
    this.plans.clear();
    this.made.value = [];
    this.hints.value = { state: '', list: [], given: 0 };
  }

  private async planFor(item: ItemId, state: string): Promise<Plan | null> {
    let asked = this.asked.get(state);
    if (!asked) this.asked.set(state, asked = this.options.plan?.(item, state, this.heldNow) ?? Promise.resolve(null));
    const plan = await asked;
    if (plan) this.plans.set(state, plan);
    return plan;
  }

  /** Yellow up in any case: the coaches teach it that way round. */
  private get heldNow(): Hold {
    const hold = this.options.app.link.hold.peek();
    return hold?.up === 'D' ? hold : SOLVING_HOLD;
  }

  private async lookBack(last: Attempt): Promise<void> {
    const { practice } = this;
    // They began again in the middle.
    if (practice.phase.peek() !== 'done') return;
    practice.stays.value = true;
    this.last.value = last;
    const story = await this.options.story?.(practice.made!, this.heldNow).catch(console.error) ?? null;
    if (practice.last.peek() !== last || practice.phase.peek() !== 'done') return;
    batch(() => {
      this.story.value = story;
      // Someone who was shown the turns should do it once more alone.
      if (!story || (story.fine && !last.helped)) practice.stays.value = false;
      else this.walks.value = story.fine ? [] : [story.yours, story.better].filter((walk) => !!walk);
    });
  }

  /** The sentence for the first of these turns, if they're the end of a way that's known. */
  private reasonFor(left: readonly string[]): string {
    if (!left[0]) return '';
    for (const { walk } of this.plans.values()) {
      const at = walk.turns.length - left.length;
      // Half of a half turn may be done.
      if (at < 0 || walk.turns[at][0] !== left[0][0] || walk.turns.slice(at + 1).join() !== left.slice(1).join()) continue;
      const [first] = walk.ideas;
      const front = this.options.app.link.hold.value?.front ?? walk.hold.front;
      // The whole cube has to be turned before any side is.
      if (!at && !first.turns.length && front !== first.hold.front) return first.text;
      return walk.ideas.find(({ turns }) => turns.some((turn) => turn.at === at))?.text ?? '';
    }
    return '';
  }
}
