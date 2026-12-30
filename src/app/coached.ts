import { type ReadonlySignal, batch, computed, effect, signal, untracked } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import { SOLVED, type Turn, formatTurns, parseTurn } from '../cube/state';
import { DOT_MOVE, LINE_MOVE } from '../lastlayer';
import { type Attempt, type ItemId, isLastLayer, kindOf } from '../training';
import type { Highlight } from '../view3d';
import { type Preferred, itemOf } from './coaches';
import type { CubeLink, CubeListener } from './link';
import { Practice, type PracticeOptions } from './practice';
import { type Hint, type Plan, type Story, type Walk, countIn, countOf, countedText, doneOf, drilled, litFor, turnsIn } from './walks';

export interface CoachedOptions extends Omit<PracticeOptions, 'way'> {
  link: Pick<CubeLink, 'hold' | 'asked'>;
  preferred: Preferred;
  /** What to keep in colour before anything is set up. */
  lit?: Highlight | null;
}

/** After a result, the cube on screen stays as it is for this long before it shows how the next one is set up. */
const NEXT_AFTER_MS = 2_000;
/** The second half of a double turn usually follows at once. */
const HALF_MS = 500;

const NO_HINTS = { state: '', list: [] as readonly Hint[], given: 0 };
/** Without a turn for this long, someone is stuck, and the first hint comes by itself. Planning a cross takes a while. */
const STUCK_MS = { planning: 25_000, looking: 12_000, turning: 8_000 };
/** In two looks, these are done the same from any side that shows a line or a dot. Only one of those is the whole case. */
const STRAIGHT: readonly ItemId[] = [LINE_MOVE, DOT_MOVE].map((id) => itemOf('oll', id));

/** Practice with a coach beside it: hints before, a sentence for every turn that's shown, and a look back afterwards. Give it to `useCube`. */
export class Coached implements CubeListener {
  readonly hold = SOLVING_HOLD;
  readonly practice: Practice;
  /** The last go. It stays until the next one is begun. */
  readonly last = signal<Attempt | null>(null);
  /** What there is to say about it, for as long. Null if that's nothing. */
  readonly story = signal<Story | null>(null);
  /** What to play of it. While there's a story and `practice.stays`, it has the screen to itself. */
  readonly walks = signal<readonly Walk[]>([]);
  /** What this go is about, in colour. Null is everything. */
  readonly lit = signal<Highlight | null>(null);
  /** The turns of this go, and how many it takes. */
  readonly made = computed(() => {
    const [{ value: turns }, { value: task }] = [this.turned, this.practice.task];
    return task && turns.length ? countedText(task.item, turns).split(' ').filter(Boolean) : [];
  });
  readonly needed = signal(0);
  /** The last hint that was asked for. */
  readonly hint = computed<Hint | null>(() => {
    const { list, given } = this.hints.value;
    return list[given - 1] ?? null;
  });
  /** What the next hint is: only the turns are left once there are no more words. Null if they're shown already, or there's no one way. */
  readonly nextHint = computed(() => {
    const { list, given } = this.hints.value;
    const { task, hint } = this.practice;
    if (hint.value.length || !task.value) return null;
    if (!given) return 'Hint';
    return given < list.length ? 'The idea' : kindOf(task.value.item) === 'look' ? null : 'The turns';
  });
  /** The way that's shown as help, and how many of its turns are done. */
  readonly shown: ReadonlySignal<{ walk: Walk; done: number } | null>;
  /** The turn to show on the cube, and how many milliseconds it can wait, for `useNextTurn`. */
  readonly next = computed(() => {
    const { next: { value: turn }, phase } = this.practice;
    return { turn, wait: turn?.whole ? HALF_MS : phase.value === 'setup' && this.last.value ? NEXT_AFTER_MS : 0 };
  });
  /** The part of it that's due. */
  readonly idea: ReadonlySignal<Hint | null>;

  private readonly hints = signal(NO_HINTS);
  /** Quarter turns, as they were called when they were made. */
  private readonly turned = signal<readonly Turn[]>([]);
  private readonly asked = new Map<string, Promise<Plan | null>>();
  /** What came of it. */
  private readonly plans = new Map<string, Plan>();
  private state = SOLVED;
  private stuck: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: CoachedOptions) {
    this.lit.value = options.lit ?? null;
    const practice = this.practice = new Practice({
      ...options,
      coach: { straight: (item) => STRAIGHT.includes(item), ...options.coach },
      way: async (item, state) => {
        // All four pairs can go in any order, so there are hints but no one way.
        const plan = kindOf(item) === 'look' ? null : await this.planFor(item, state);
        return plan && heldText(SOLVING_HOLD, formatTurns(turnsIn(plan.walk).flatMap(({ turns }) => turns)));
      },
    });
    practice.leave = () => practice.skip();
    practice.more = () => {
      const better = this.story.peek()?.better;
      if (better) this.look(better);
    };

    const { link, preferred } = options;
    const way = computed(() => { const { value } = practice.way; return value && `${value.alg} ${value.top} ${value.front} ${value.from}`; });
    // Not again for every turn.
    const walk = computed((): Walk | null => {
      if (!way.value) return null;
      const [{ item }, shown] = [practice.task.peek()!, practice.way.peek()!];
      return isLastLayer(item) ? drilled(item, shown, preferred) : this.plans.get(shown.from)?.walk ?? null;
    });
    /** The walk begins by turning the whole cube, and that hasn't been done yet. */
    const isBefore = computed(() => {
      const turned = practice.phase.value === 'ready' && walk.value?.ideas[0].turns.at(-1);
      return !!turned && !turned.turns.length && link.hold.value?.front !== turned.hold.front;
    });
    let latest: { walk: Walk; done: number } | null = null;
    this.shown = computed(() => {
      if (walk.value) return latest = { walk: walk.value, done: isBefore.value ? 0 : doneOf(turnsIn(walk.value), practice.way.value!.done) };
      // A finished one stays in view for a moment.
      return latest = latest && ['done', 'preparing'].includes(practice.phase.value) ? { walk: latest.walk, done: countIn(latest.walk) } : null;
    });
    this.idea = computed(() => {
      if (!this.shown.value) return null;
      const { walk: { ideas }, done } = this.shown.value;
      let count = 0;
      const due = ideas.findIndex(({ turns: { length } }) => (length ? (count += length) > done : count === done));
      const all = due < 0 ? ideas : ideas.slice(0, due + 1);
      return { ...all.at(-1)!, text: all.findLast(({ text }) => text)?.text ?? '' };
    });

    effect(() => {
      const [phase, start, task] = [practice.phase.value, practice.start.value, practice.task.value];
      if (phase === 'preparing') untracked(() => this.clear());
      if (!start || !task || (phase !== 'setup' && phase !== 'ready')) return;
      untracked(() => batch(() => {
        this.lit.value = litFor(task.item, start);
        const plan = this.plans.get(start);
        this.needed.value = plan ? countOf(plan.walk) : 0;
      }));
    });
    effect(() => {
      const [phase, task, { given }] = [practice.phase.value, practice.task.value, this.hints.value];
      this.turned.value;
      clearTimeout(this.stuck);
      const isRunning = phase === 'ready' || phase === 'turning';
      // An algorithm is shown by the drill itself, and a blind cross is planned for as long as they like.
      if (!isRunning || !task || given || isLastLayer(task.item) || task.mode === 'blind') return;
      const wait = phase === 'turning' ? STUCK_MS.turning : kindOf(task.item) === 'cross' ? STUCK_MS.planning : STUCK_MS.looking;
      this.stuck = setTimeout(() => { if (!practice.hint.peek().length) void this.giveHint(false); }, wait);
    });
    effect(() => {
      const last = practice.last.value;
      if (last) untracked(() => void this.lookBack(last));
    });
  }

  /** Plays one part of the last go, and leaves everything else until they've seen it. */
  look(walk: Walk): void {
    batch(() => {
      this.practice.stays.value = true;
      this.walks.value = [walk];
    });
  }

  /** Gives away a little more each time: what to look at, the idea, and then the turns, unless they didn't ask for it. */
  async giveHint(isAsked = true): Promise<void> {
    const { state, practice } = this;
    const task = practice.task.peek();
    if (!task) return;
    if (this.hints.peek().state !== state) {
      const plan = await this.planFor(task.item, state);
      // A sentence is only true for its own turns, so a later one wouldn't do.
      if (this.state !== state) return;
      if (plan) this.hints.value = { state, list: plan.hints.filter(({ text }) => text), given: 0 };
    }
    const { list, given } = this.hints.peek();
    if (given < list.length) this.hints.value = { state, list, given: given + 1 };
    else if (isAsked) await practice.show();
  }

  cubeState(state: string): void {
    this.state = state;
    this.practice.cubeState(state);
  }
  cubeTurn(move: CubeMove): void {
    const { link: { hold, asked } } = this.options;
    const phase = this.practice.phase.peek();
    this.state = move.state;
    if (phase === 'setup' && this.isAsAsked(move)) this.close(true);
    if (phase === 'ready' || phase === 'turning') {
      const turn = parseTurn(heldText(hold.peek() ?? asked.peek(), move.turn));
      this.turned.value = phase === 'ready' ? [turn] : [...this.turned.peek(), turn];
      if (!this.practice.hint.peek().length) this.hints.value = NO_HINTS;
    }
    this.practice.cubeTurn(move);
  }
  cubeTilt(): void {}
  cubeGone(): void { this.practice.cubeGone(); }

  /** The next one is about to be set up. */
  private clear(): void {
    this.close();
    this.asked.clear();
    this.plans.clear();
    this.turned.value = [];
    this.hints.value = NO_HINTS;
  }

  /** The last one is over. A good result stays in view until the next one is `begun`. */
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

  private async planFor(item: ItemId, state: string): Promise<Plan | null> {
    let asked = this.asked.get(state);
    if (!asked) {
      const { options: { ask, preferred }, practice: { phase, start } } = this;
      const from = phase.peek() === 'preparing' ? state : start.peek()!;
      this.asked.set(state, asked = ask('planFor', item, from, state, this.heldNow, preferred));
    }
    const plan = await asked;
    if (plan) this.plans.set(state, plan);
    return plan;
  }

  /** Yellow up in any case: the coaches teach it that way round. */
  private get heldNow(): Hold {
    const hold = this.options.link.hold.peek();
    return hold?.up === SOLVING_HOLD.up ? hold : SOLVING_HOLD;
  }

  private async lookBack(last: Attempt): Promise<void> {
    const { practice } = this;
    // They began again in the middle.
    if (practice.phase.peek() !== 'done') return;
    batch(() => { [this.last.value, this.story.value] = [last, null]; });
    // Not how the go was kept: after a long wait it counts for less, but there's as much to say.
    const { mode } = practice.task.peek()!;
    if (mode === 'learn' || isLastLayer(last.item) || kindOf(last.item) === 'look') return;
    practice.stays.value = true;
    const story = await this.options.ask('storyOf', last.item, practice.made!, this.heldNow).catch(console.error) ?? null;
    if (practice.last.peek() !== last || practice.phase.peek() !== 'done') return;
    batch(() => {
      this.story.value = story;
      // Someone who asked for the turns should do it once more alone.
      const wasAsked = last.helped && mode === 'test';
      if (!story || (story.fine && !wasAsked)) practice.stays.value = false;
      else this.walks.value = story.fine ? [] : [story.yours, story.better].filter((walk) => !!walk);
    });
  }
}
