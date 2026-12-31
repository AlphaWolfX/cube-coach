import { type ReadonlySignal, batch, computed, effect, signal, untracked } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { type AlgStep, type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import { SOLVED, type Turn, applyTurns, formatTurn, formatTurns, parseTurn, parseTurns } from '../cube/state';
import { titled, triggerOf } from '../cube/triggers';
import { DOT_MOVE, LINE_MOVE } from '../lastlayer';
import { type Attempt, type ItemId, isLastLayer, kindOf } from '../training';
import type { Highlight } from '../view3d';
import { type Bite, bitesFor, hintIn, spokenBite, spokenText, spokenTurn } from './bites';
import { type Preferred, itemOf } from './coaches';
import type { CubeLink, CubeListener } from './link';
import { Practice, type PracticeOptions } from './practice';
import { type Hint, type Idea, LAST_LAYER, type Plan, type NextOnCube, type Story, type Walk, countIn, countOf, countedText, doneOf, handLesson, litFor, nextOnCube, unshownOnCube, firstOnCube, backAsWide, backText, pictureOf, quartersIn, stateAfter, turnsIn } from './walks';

export interface CoachedOptions extends Omit<PracticeOptions, 'way'> {
  link: Pick<CubeLink, 'hold' | 'asked'> & Partial<Pick<CubeLink, 'wide'>>;
  preferred: Preferred;
  /** What to keep in colour before anything is set up. */
  lit?: Highlight | null;
}

/** What the coach says about the next turn: the one thought and, quietly above it, what it's part of. Or that they went wrong. */
export type Said = Hint & Pick<Idea, 'look'> & { wrong?: boolean };

/** After turns that were shown: all of them once more, from where it began, to remember. */
export interface Summary {
  item: ItemId;
  walk: Walk;
  /** Its own pieces, and the centers they belong to. */
  lit: Highlight | null;
  /** How many turns it took them alone, from the same cube. */
  used?: number;
}

/** Without a turn for this long, the coach gives a hint without being asked: long enough to see it alone, too short to get stuck. */
const LOOKING_MS = { f2l: 5_000, oll: 3_000, pll: 3_000, look: 3_000 };
/** The cross is planned as a whole, so that takes longer the more turns it has. */
const PLANNING_MS = { turn: 2_000, least: 4_000 };
const TURNING_MS = { cross: 3_000, f2l: 2_000, oll: 2_000, pll: 2_000, look: 2_000 };
/** What there is to remember has the screen for this long before the way back begins. */
const SUMMARY_MS = 2_000;
/** Hands take a moment to come to rest, or they line up the top. After that, a turn means they want to go on. */
const REST_MS = 1_000;
/** Whoever is being told what to turn, and turns nothing for this long, may not have heard it. But not for ever. */
const AGAIN_MS = 7_000;
const MOST_TIMES = 3;
/** Most people notice a wrong turn themselves. */
const WRONG_MS = 500;
const CENTERS = ['F', 'R', 'B', 'L'];
/** In two looks, these are done the same from any side that shows a line or a dot. Only one of those is the whole case. */
const STRAIGHT: readonly ItemId[] = [LINE_MOVE, DOT_MOVE].map((id) => itemOf('oll', id));

/** A way, and how many of its turns are done. */
interface At { walk: Walk; done: number }
/** All of its turns, in patterns. They stay in view until they're done, on one line. `step`: they're led through it a pattern at a time. */
export interface Alg { patterns: readonly (readonly string[])[]; done: number; step: boolean }
/** The algorithm as the way to where it begins: done twice or three times, it brings the cube back. `left` counts this time as well. */
export interface Round extends Alg { left: number; of: number }

/** The turns of a walk, in the patterns they're taught in. */
export function patternsOf(step: Parameters<typeof bitesFor>[0], walk: Walk): string[][] {
  const texts = turnsIn(walk).map(({ text }) => text);
  return bitesFor(step, walk).map(({ from, to }) => texts.slice(from, to));
}

/** Without the turns of the whole cube that come next: the cube doesn't report those. */
const surelyDone = (steps: readonly AlgStep[], done: number): number => steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1;
/** Those are due until they hold it that way, or go on. */
function seenDone(steps: readonly AlgStep[], done: number, hold: Hold | null): number {
  let seen = surelyDone(steps, done);
  while (seen < done && hold?.front === steps[seen].hold.front && hold.up === steps[seen].hold.up) seen++;
  return seen;
}

/**
 * Practice with a coach beside it: one thought once they stop, the turns if they ask, and a look back afterwards. By
 * itself it never shows a turn or makes a sound. "Hint" and "Help" are the same two helpers as in a solve: a hint is
 * the thought alone, and help is the turns, a pattern at a time, which stay until they're done. A cross isn't learned by
 * its turns, so there help is the thought for every one of them. Whoever says so hears it as well, whoever taps only sees
 * it. Give it to `useCube`.
 */
export class Coached implements CubeListener {
  readonly hold = SOLVING_HOLD;
  readonly practice: Practice;
  /** The last go. It stays until the next one is begun. */
  readonly last = signal<Attempt | null>(null);
  /** What there is to say about it, for as long. Null if that's nothing. */
  readonly story = signal<Story | null>(null);
  /** What to play of it. While there's a story and `practice.stays`, it has the screen to itself. */
  readonly walks = signal<readonly Walk[]>([]);
  /** They were shown the turns, and this is what to keep of them. */
  readonly summary = signal<Summary | null>(null);
  /** They had to stop in a cross: what came next there. */
  readonly missed = signal<Said | null>(null);
  /** What this go is about, in colour. Null is everything. */
  readonly lit = signal<Highlight | null>(null);
  /** The turns of this go, and how many it takes. */
  readonly made = computed(() => {
    const [{ value: turns }, { value: task }] = [this.turned, this.practice.task];
    return task && turns.length ? countedText(task.item, turns).split(' ').filter(Boolean) : [];
  });
  readonly needed = signal(0);
  /** There's something to show in this go, for whoever asks. */
  readonly canAsk = computed(() => {
    const { phase, task } = this.practice;
    return ['ready', 'turning'].includes(phase.value) && !!task.value && kindOf(task.value.item) !== 'look' && task.value.mode !== 'blind';
  });
  /** What they asked for. Help is for whoever is led, too. */
  readonly wants = signal<'nothing' | 'hint' | 'help'>('nothing');
  /** In a cross and in a pair they see the thought for every turn, and all of the turns. */
  readonly byIdea = computed(() => { const { value: task } = this.practice.task; return !!task && ['cross', 'f2l'].includes(kindOf(task.item)); });
  /** There's more to say than what's in view. */
  readonly canHint = computed(() => this.canAsk.value && !this.practice.isShown.value && this.giving.value !== 'thought');
  /** One thought, while no turns are in view. It comes by itself a while after the last turn, or when they ask, and goes on with every turn that follows it. */
  readonly hint: ReadonlySignal<Said | null>;
  /** The way that's in view, and how many of its turns are done. */
  readonly shown: ReadonlySignal<At | null>;
  readonly alg: ReadonlySignal<Alg | null>;
  /** The set-up, where that's the algorithm itself. */
  readonly twice: ReadonlySignal<Round | null>;
  /** The algorithm they're learning, while a set-up of other turns has the large place. */
  readonly learning: ReadonlySignal<readonly (readonly string[])[] | null>;
  /** They'd rather not see its turns, until they ask for them again. */
  readonly isFromMemory = signal(false);
  /** The thought for what's due of it. */
  readonly idea: ReadonlySignal<Said | null>;
  /** The turn to show on the cube, for `useNextTurn`. */
  readonly next = computed((): NextOnCube => {
    const { practice: { hint, setup, twice, way, start, task, next: { value: turn } } } = this;
    const { value: shown } = this.shown;
    const ahead = (hint.value.length ? hint : setup).value.map(({ text }) => parseTurn(text));
    if (hint.value.length && shown && way.value) return nextOnCube(turn, ahead, turnsIn(shown.walk), way.value.done);
    if (twice.value && start.value) return nextOnCube(turn, ahead, turnsIn(this.taught(task.peek()!.item, start.value)), twice.value.done);
    // From memory: nothing is shown, but the picture has to know a turn of the middle layer when it comes.
    const { value: at } = this.at;
    const unshown = turn ? undefined
      : at && way.value ? unshownOnCube(this.practice.ahead, turnsIn(at.walk), way.value.done, !!this.practice.astray.value)
        // Before the first turn says which way they take: one that begins with the middle layer, or has it somewhere.
        : firstOnCube(this.practice.ahead);
    return { ...nextOnCube(turn, ahead), ...(unshown && { unshown }) };
  });

  /** Where they are, whether that's in view or not. */
  private readonly at: ReadonlySignal<At | null>;
  private readonly bite: ReadonlySignal<Bite | null>;
  /** Quarter turns, as they were called when they were made. */
  private readonly turned = signal<readonly Turn[]>([]);
  /** In the last layer, lining up the top is still looking. */
  private readonly begun = signal(false);
  /** The hint that's in view: `first` is what to see, or a whole pair in one breath, and `thought` is for what's due. */
  private readonly giving = signal<'nothing' | 'first' | 'thought'>('nothing');
  private readonly first = signal<Said | null>(null);
  /** Turns were in view during this go. */
  private wereShown = false;
  /** The last one they did without. */
  private alone: { start: string; used: number } | null = null;
  private overAt = 0;

  private readonly asked = new Map<string, Promise<Plan | null>>();
  /** The ways that are taught, by item and cube. */
  private readonly plans = new Map<string, Plan>();
  private state = SOLVED;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private onward: ReturnType<typeof setTimeout> | undefined;

  /** They asked out loud, so it answers out loud. */
  private isAloud = false;
  /** What was said last, and how often, and what was said about a pattern. */
  private said = '';
  private explained = '';
  private times = 0;
  private repeat: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: CoachedOptions) {
    this.lit.value = options.lit ?? null;
    const practice = this.practice = new Practice({
      ...options,
      coach: { straight: (item) => STRAIGHT.includes(item), ...options.coach },
      way: async (item, state) => {
        // All four pairs can go in any order, so there are hints but no one way.
        const plan = kindOf(item) === 'look' ? null : await this.planFor(item, state);
        if (plan) this.plans.set(`${item} ${state}`, plan);
        return plan && heldText(SOLVING_HOLD, formatTurns(turnsIn(plan.walk).flatMap(({ turns }) => turns)));
      },
    });
    const { link, preferred, cues } = options;

    const way = computed(() => { const { value } = practice.way; return value && `${value.alg} ${value.top} ${value.front} ${value.from}`; });
    // Not again for every turn.
    const walk = computed((): Walk | null => {
      if (!way.value) return null;
      const [{ item }, on] = [practice.task.peek()!, practice.way.peek()!];
      return isLastLayer(item) ? handLesson(item, on, preferred) : this.plans.get(`${item} ${on.from}`)?.walk ?? null;
    });
    /** The walk begins by turning the whole cube, and that hasn't been done yet. */
    const isBefore = computed(() => {
      const turned = practice.phase.value === 'ready' && walk.value?.ideas[0].turns.at(-1);
      return !!turned && !turned.turns.length && link.hold.value?.front !== turned.hold.front;
    });
    this.at = computed(() => walk.value && { walk: walk.value, done: isBefore.value ? 0 : doneOf(turnsIn(walk.value), practice.way.value!.done) });
    let latest: At | null = null;
    this.shown = computed(() => {
      if (practice.isShown.value && this.at.value) return latest = this.at.value;
      // A finished one stays in view for a moment.
      return latest = latest && ['done', 'preparing'].includes(practice.phase.value) ? { walk: latest.walk, done: countIn(latest.walk) } : null;
    });
    const latestWalk = computed(() => walk.value ?? this.shown.value?.walk);
    const bites = computed(() => (latestWalk.value ? bitesFor(this.step, latestWalk.value) : []));
    const patterns = computed(() => (latestWalk.value ? patternsOf(this.step, latestWalk.value) : []));
    const biteAt = ({ done }: At) => bites.value.find(({ to }) => to > done) ?? bites.value.at(-1) ?? null;
    const thoughtAt = (at: At) => this.thoughtAt(at, patterns.value[bites.value.indexOf(biteAt(at)!)]?.join(' '));
    this.bite = computed(() => this.at.value && biteAt(this.at.value));
    this.alg = computed(() => {
      const { value: shown } = this.shown;
      return shown && { patterns: patterns.value, done: seenDone(turnsIn(shown.walk), shown.done, link.hold.value) - (bites.value[0]?.from ?? 0), step: !this.byIdea.value && (this.wants.value === 'help' || practice.task.value?.mode === 'learn') };
    });
    this.twice = computed(() => {
      const [{ value: twice }, { value: from }] = [practice.twice, practice.start];
      if (!twice || !from) return null;
      const first = this.taught(practice.task.peek()!.item, from);
      const steps = turnsIn(first);
      // The top may have to be turned before the second time.
      const isMore = quartersIn(twice.turns) > quartersIn(steps.flatMap(({ turns }) => turns));
      const more = isMore ? [[heldText(SOLVING_HOLD, formatTurn(twice.turns.at(-1)!))]] : [];
      return { patterns: [...patternsOf('pll', first), ...more], done: seenDone(steps, doneOf(steps, twice.done), link.hold.value), step: true, left: twice.left, of: twice.of };
    });
    this.learning = computed(() => {
      const [{ value: task }, { value: from }] = [practice.task, practice.start];
      if (practice.phase.value !== 'setup' || !from || task?.mode !== 'learn' || !isLastLayer(task.item) || practice.twice.value || this.isFromMemory.value) return null;
      return patternsOf(this.step, this.taught(task.item, from));
    });
    this.idea = computed(() => {
      const { value: shown } = this.shown;
      if (!shown) return null;
      const said = thoughtAt(shown);
      // Before the first turn there's time to see where it all goes.
      return this.step === 'pll' && practice.phase.value === 'ready' ? { ...said, lit: pictureOf(shown.walk) } : said;
    });
    this.hint = computed(() => {
      if (this.giving.value === 'nothing' || practice.hint.value.length) return null;
      if (this.giving.value === 'first') return this.first.value;
      const [said, { value: count }] = [this.at.value && thoughtAt(this.at.value), practice.astray];
      return said && count ? { ...said, look: '', text: count === 1 ? 'The last turn was wrong.' : `The last ${count} turns were wrong.`, wrong: true } : said;
    });

    effect(() => {
      const [phase, start, task] = [practice.phase.value, practice.start.value, practice.task.value];
      if (phase === 'preparing') untracked(() => this.clear());
      if (phase === 'done') untracked(() => { practice.choice.value = null; practice.offered.value = false; });
      if (!start || !task || (phase !== 'setup' && phase !== 'ready')) return;
      untracked(() => batch(() => {
        this.lit.value = litFor(task.item, start);
        const plan = this.plans.get(`${task.item} ${start}`);
        this.needed.value = plan ? countOf(plan.walk) : 0;
      }));
    });
    effect(() => { if (practice.phase.value === 'ready' && practice.choice.value === 'led') untracked(() => { this.wants.value = 'help'; void practice.show(true); }); });
    effect(() => { if (practice.phase.value === 'ready' && this.isFromMemory.value && practice.task.peek()?.mode === 'learn') untracked(() => practice.hide()); });
    effect(() => { if (practice.isShown.value) this.wereShown = true; });
    effect(() => {
      const isQuiet = !practice.hint.value.length && this.giving.value === 'nothing' && !practice.asks.value;
      const [phase, { value: task }] = [practice.phase.value, practice.task];
      this.turned.value;
      clearTimeout(this.soon);
      if (isQuiet && task && task.mode !== 'blind' && (phase === 'ready' || phase === 'turning')) this.soon = setTimeout(() => void this.tell(), this.patience(task.item));
    });
    effect(() => {
      const last = practice.last.value;
      if (last) untracked(() => void this.lookBack(last));
    });
    // They can say it as well. From the first go on it listens, and only stops with the practice.
    effect(() => {
      if (!this.canAsk.value || !cues) return;
      untracked(() => cues.listen((word) => { if (word === 'help') this.help(true); else void this.giveHint(true); }));
      return () => {
        if (this.isAloud) cues.finish();
        clearTimeout(this.repeat);
        [this.isAloud, this.said] = [false, ''];
      };
    });
    effect(() => {
      [practice.hint.value, this.shown.value];
      untracked(() => this.say());
    });
  }

  /** Plays one part of the last go, and leaves everything else until they've seen it. */
  look(walk: Walk): void {
    batch(() => {
      this.practice.stays.value = true;
      this.walks.value = [walk];
    });
  }

  /** They'd rather find it themselves: one thought, and no turns. The second time it says more than what to look for. */
  async giveHint(isAloud = false): Promise<void> {
    const { practice, wants } = this;
    if (!this.canAsk.peek()) return;
    if (practice.asks.peek()) practice.choice.value = 'alone';
    if (wants.peek() !== 'help') {
      this.answer(isAloud);
      wants.value = 'hint';
      if (!practice.isShown.peek()) await this.tell(true);
    }
    const said = () => this.idea.peek() ?? this.hint.peek();
    if (isAloud && said()) this.options.cues?.talk(() => (this.canAsk.peek() ? spokenText(said()?.text ?? '') : ''));
  }

  /** They want to be taken through the turns, a pattern at a time. */
  help(isAloud = false): void {
    const { practice, wants } = this;
    if (!this.canAsk.peek() || (wants.peek() === 'help' && (this.isAloud || !isAloud))) return;
    this.answer(isAloud);
    const isLed = practice.asks.peek();
    this.isFromMemory.value = false;
    wants.value = 'help';
    if (isLed) practice.choice.value = 'led';
    else if (practice.isShown.peek()) this.say();
    else void practice.show();
  }

  /** They want to try the algorithm they're learning without its turns, this time and from then on. */
  fromMemory(): void {
    this.answer(false);
    batch(() => {
      this.wants.value = 'nothing';
      this.isFromMemory.value = true;
      this.practice.hide();
      this.wereShown = this.practice.phase.peek() === 'turning';
    });
  }

  /** They've seen enough, and go on alone. */
  hide(): void {
    this.answer(false);
    batch(() => {
      this.wants.value = 'nothing';
      this.practice.hide();
    });
  }

  /** They know the way now. All of it stays in view. */
  stopHelp(): void {
    this.answer(false);
    this.wants.value = 'hint';
  }

  /** The same once more, from the same start. If it `offers` a choice, that's made once it's set up. */
  again(choice: 'alone' | 'led' | null = null, offers = this.practice.offered.peek()): void {
    const { practice } = this;
    // The way there is in view already.
    if (choice === 'alone' && this.summary.peek() && practice.phase.peek() === 'setup') return this.close(true);
    batch(() => {
      practice.choice.value = choice;
      practice.offered.value = offers;
      practice.again();
    });
  }

  /** On to the next one. */
  skip(): void {
    const { practice } = this;
    batch(() => {
      this.close(true);
      practice.choice.value = null;
      practice.offered.value = false;
      practice.skip();
    });
  }

  cubeState(state: string): void {
    this.state = state;
    this.practice.cubeState(state);
  }
  cubeTurn(move: CubeMove): void { batch(() => this.turn(move)); }
  cubeTilt(): void {}
  cubeGone(): void {
    this.practice.cubeGone();
    this.options.cues?.listen(null);
  }

  /** Everything that comes of one turn comes at once, so what stays in view never blinks. */
  private turn(move: CubeMove): void {
    const { practice, options: { link: { hold, asked } } } = this;
    const phase = practice.phase.peek();
    this.state = move.state;
    if (phase === 'done') {
      practice.cubeTurn(move);
      if (practice.stays.peek() && !this.summary.peek() && performance.now() - this.overAt > REST_MS) this.again(null, practice.task.peek()!.mode !== 'blind');
      return;
    }
    if (phase === 'setup') {
      const isAsked = this.isAsAsked(move);
      if (isAsked) this.close(true);
      practice.cubeTurn(move);
      // Nobody has begun yet, so there's nothing to take back.
      if (!isAsked && this.summary.peek()) practice.reroute();
      return;
    }
    if (phase !== 'ready' && phase !== 'turning') return practice.cubeTurn(move);

    if (practice.asks.peek()) practice.choice.value = 'alone';
    const { face } = parseTurn(move.turn);
    const turn = parseTurn(heldText(hold.peek() ?? asked.peek(), move.turn));
    this.turned.value = phase === 'ready' ? [turn] : [...this.turned.peek(), turn];
    if (face !== SOLVING_HOLD.up || !isLastLayer(practice.task.peek()!.item)) this.begun.value = true;
    const bite = this.bite.peek();
    practice.cubeTurn(move);
    this.goOn(bite);
  }

  /** What becomes of a hint after a turn. `bite` is what was due before it. */
  private goOn(bite: Bite | null): void {
    const { practice, giving } = this;
    if (!['ready', 'turning'].includes(practice.phase.peek())) return void (giving.value = 'nothing');
    const isLast = isLastLayer(practice.task.peek()!.item);
    /** An algorithm goes on by itself unless they asked, because from here on they may know it again. */
    const isWanted = !isLast || this.wants.peek() === 'hint';
    // There may be another way on from here, so that takes another look.
    if (practice.astray.peek() && !(isLast && isWanted)) return void (giving.value = 'nothing');
    const isPast = !!bite && (this.at.peek()?.done ?? 0) >= bite.to;
    // It's another look at the same case.
    if (isLast && !this.begun.peek() && giving.peek() === 'first') return void this.tell();
    if (giving.peek() === 'first') this.think(isWanted);
    else if (isLast && isPast && !isWanted) giving.value = 'nothing';
  }

  /** The thought for what's due. In an algorithm it says what comes next, so they didn't know it alone. */
  private think(isWanted = true): void {
    if (isWanted && isLastLayer(this.practice.task.peek()!.item)) this.practice.told();
    this.giving.value = isWanted ? 'thought' : 'nothing';
  }

  /** How long they can stop before there's a hint. */
  private patience(item: ItemId): number {
    const kind = kindOf(item);
    const isLooking = isLastLayer(item) ? !this.begun.value : this.practice.phase.value === 'ready';
    if (!isLooking) return TURNING_MS[kind];
    return kind === 'cross' ? Math.max(PLANNING_MS.least, PLANNING_MS.turn * this.needed.peek()) : LOOKING_MS[kind];
  }

  /** Says one thing about the cube as it is now, whether they asked or not. */
  private async tell(isAsked = false): Promise<void> {
    const { state, practice, plans } = this;
    const isMore = isAsked && this.giving.peek() === 'first';
    const { item } = practice.task.peek()!;
    const isLast = isLastLayer(item);
    // A sentence is only true for its own turns, so a later one wouldn't do.
    const isLate = () => this.state !== state || !!practice.hint.peek().length || !['ready', 'turning'].includes(practice.phase.peek());
    const give = (first: Said) => batch(() => { [this.first.value, this.giving.value] = [first, 'first']; });

    if (kindOf(item) === 'look' || (isLast && !isMore && !this.begun.peek())) {
      const plan = await this.planFor(item, state).catch(console.error);
      const said = plan?.hints.filter(({ text }) => text) ?? [];
      if (said.length && !isLate()) give({ ...said.at(-1)!, ...(said.length > 1 && { look: said[0].text }) });
      return;
    }
    if (practice.astray.peek()) {
      // Their own turns may lead there as well. If not, that's only for whoever asks.
      const isOnTheWay = !isLast && await practice.goOnFromHere();
      if (isLate() || (!isOnTheWay && !isAsked)) return;
    }
    const { value: at } = this.at;
    if (!at) return;
    const recap = !isMore && !this.turned.peek().length && plans.get(`${item} ${state}`)?.walk.recap;
    if (recap) return give({ ...this.thoughtAt(at), look: '', text: recap });
    this.think();
  }

  /** The thought for what's due. In the last layer it's the same for a whole pattern, which may have a name. */
  private thoughtAt({ walk, done }: At, pattern = ''): Said {
    if (isLastLayer(this.practice.task.peek()!.item)) {
      const { text, lit } = hintIn(walk, done);
      // A pattern that everyone knows by a name.
      const known = triggerOf(pattern);
      const name = known ? titled(known) : '';
      return { look: text.toLowerCase().includes(name.toLowerCase()) ? '' : name && `${name}.`, text, lit, about: [] };
    }
    const { ideas } = walk;
    let count = walk.before.length;
    const due = ideas.findIndex(({ turns: { length } }) => (length ? (count += length) > done : count === done));
    const all = due < 0 ? ideas : ideas.slice(0, due + 1);
    const { look = '', lit, about } = all.at(-1)!;
    return { look: this.step === 'f2l' ? look : '', text: all.findLast(({ text }) => text)?.text ?? '', lit, about };
  }

  /** The algorithm that's taught for a case, from the side it's taught from. */
  private taught(item: ItemId, from: string): Walk {
    return handLesson(item, { alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from }, this.options.preferred);
  }

  private get step(): 'cross' | 'f2l' | 'oll' | 'pll' {
    const kind = kindOf(this.practice.task.peek()!.item);
    return kind === 'look' ? 'f2l' : kind;
  }

  /** Whoever taps is answered without a sound, and may still say it instead. */
  private answer(isAloud: boolean): void {
    const { cues } = this.options;
    [this.isAloud, this.said, this.explained] = [isAloud, '', ''];
    if (isAloud) return;
    clearTimeout(this.repeat);
    cues?.talk('');
  }

  /** The pattern that's due, or in a cross and in a pair what the next turn does, as soon as the one before it is done, and then it waits. */
  private say(): void {
    clearTimeout(this.repeat);
    const { practice, options: { cues, link } } = this;
    if (!cues) return;
    const [{ value: shown }, bite, [next]] = [this.shown, this.bite.peek(), practice.hint.peek()];
    if (!this.isAloud || this.wants.peek() !== 'help' || !this.canAsk.peek() || !next) return;
    const back = next.wrong && backText(link.hold.peek() ?? link.asked.peek(), backAsWide(next, link.wide?.peek() ?? null));
    if (!back && (!shown || !bite)) return;
    const idea = back || !this.byIdea.peek() ? '' : this.idea.peek()!.text;
    const what = back ? `back ${back}` : `${idea ? shown!.done : bite!.from}`;
    const isNew = what !== this.said;
    if (isNew) [this.said, this.times] = [what, 0];
    const left = () => {
      const { walk, done } = this.shown.peek() ?? shown!;
      const steps = turnsIn(walk);
      return steps.slice(Math.max(bite!.from, surelyDone(steps, done)), bite!.to).map(({ text }) => text);
    };
    /** What it's about comes before its turns, but the same thing never twice in a row. */
    const news = () => {
      const text = this.idea.peek()?.text ?? '';
      return text === this.explained ? '' : this.explained = text;
    };
    const tell = () => {
      // Another line may have to end first, and they may have gone on by then.
      cues.talk(() => (this.said !== what ? '' : back ? `Back. ${spokenTurn(back)}.` : idea ? spokenText(idea) : spokenBite(news(), left())));
      if (++this.times < MOST_TIMES) again();
    };
    const again = () => { this.repeat = setTimeout(() => (cues.isTalking ? again() : tell()), AGAIN_MS); };
    if (isNew && !back) tell();
    else if (this.times < MOST_TIMES && isNew) this.repeat = setTimeout(tell, WRONG_MS);
    else if (this.times < MOST_TIMES) again();
  }

  /** The next one is about to be set up. */
  private clear(): void {
    this.close();
    this.asked.clear();
    this.wereShown = false;
    this.wants.value = 'nothing';
    this.turned.value = [];
    this.begun.value = false;
    this.giving.value = 'nothing';
  }

  /** The last one is over. What there is to see of it stays in view until the next one is `begun`. */
  private close(begun = false): void {
    clearTimeout(this.onward);
    batch(() => {
      if (begun || this.practice.stays.peek()) this.story.value = this.last.value = this.summary.value = this.missed.value = null;
      this.walks.value = [];
      this.practice.stays.value = false;
    });
  }

  private isAsAsked({ turn }: CubeMove): boolean {
    const asked = parseTurn(this.practice.setup.peek()[0].text);
    const { face, quarters } = parseTurn(turn);
    return face === asked.face && (quarters === asked.quarters || asked.quarters === 2);
  }

  private planFor(item: ItemId, state: string): Promise<Plan | null> {
    let asked = this.asked.get(state);
    if (!asked) {
      const { options: { ask, preferred }, practice: { phase, start } } = this;
      const from = phase.peek() === 'preparing' ? state : start.peek()!;
      this.asked.set(state, asked = ask('planFor', item, from, state, this.heldNow, preferred));
    }
    return asked;
  }

  /** Yellow up in any case: the coaches teach it that way round. */
  private get heldNow(): Hold {
    const hold = this.options.link.hold.peek();
    return hold?.up === SOLVING_HOLD.up ? hold : SOLVING_HOLD;
  }

  private async lookBack(last: Attempt): Promise<void> {
    const { practice, wereShown } = this;
    // They began again in the middle.
    if (practice.phase.peek() !== 'done') return;
    const { item } = last;
    const { mode } = practice.task.peek()!;
    const made = practice.made!;
    const whole = this.shown.peek()?.walk;
    this.overAt = performance.now();
    batch(() => {
      this.last.value = last;
      this.story.value = this.missed.value = this.summary.value = null;
      const used = this.alone?.start === made.start ? this.alone.used : undefined;
      if (wereShown && last.ok && whole) this.summary.value = { item, walk: this.plans.get(`${item} ${made.start}`)?.walk ?? whole, lit: isLastLayer(item) ? { pieces: [...LAST_LAYER, ...CENTERS] } : litFor(item, made.start), used };
    });
    if (kindOf(item) === 'look') return;
    if (this.summary.peek()) {
      // Learning a case goes on as planned. Everything else is theirs to do once more, alone.
      if (mode === 'learn' || (isLastLayer(item) && !this.options.offers)) return;
      practice.stays.value = true;
      this.onward = setTimeout(() => {
        practice.stays.value = false;
        this.again('alone');
      }, SUMMARY_MS);
      return;
    }
    // The same turns once more finish it, so that comes first.
    if (isLastLayer(item)) return void (practice.stays.value = !last.ok && !practice.repeats);
    practice.stays.value = true;
    const story = await this.options.ask('storyOf', item, made, this.heldNow).catch(console.error) ?? null;
    const isPlanned = kindOf(item) !== 'cross' || mode === 'blind' || made.planned === undefined;
    const missed = !story?.fine || isPlanned ? null : await this.missedIn(item, made.start, applyTurns(made.start, formatTurns(parseTurns(made.turns).slice(0, made.planned))));
    if (practice.last.peek() !== last || practice.phase.peek() !== 'done') return;
    if (story) this.alone = { start: made.start, used: story.used };
    batch(() => {
      [this.story.value, this.missed.value] = [story, missed];
      if (!story || story.fine) practice.stays.value = false;
      else this.walks.value = [story.yours, story.better].filter((walk) => !!walk);
    });
  }

  /** What they hadn't planned yet when they stopped there. */
  private async missedIn(item: ItemId, start: string, state: string): Promise<Said | null> {
    // On the way that's taught, it's the next thing there. From anywhere else, it's how to begin.
    const taught = this.plans.get(`${item} ${start}`)?.walk;
    const steps = taught ? turnsIn(taught) : [];
    const done = steps.findIndex((_, i) => stateAfter(start, steps.slice(0, i)) === state);
    if (taught && done > 0) return this.thoughtAt({ walk: taught, done });
    const plan = await this.planFor(item, state).catch(console.error);
    return plan ? this.thoughtAt({ walk: plan.walk, done: 0 }) : null;
  }
}
