import { batch, effect, signal, untracked } from '@preact/signals';
import type { Cues } from '../cues';
import { type AlgStep, type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import { type Turn, applyTurns, formatTurn, formatTurns, isSolved } from '../cube/state';
import { crossDone } from '../f2l';
import { edgesOriented, f2lSolved, lookCase, nameOf, recognise, twoLook } from '../lastlayer';
import { Follower, type Goal, type ItemId, isMastered, kindOf } from '../training';
import type { StripTurn } from '../ui';
import type { Highlight } from '../view3d';
import type { AskCoach } from './answers';
import { type Bite, bitesFor, hintIn, spokenText, spokenTurn, spokenTurns } from './bites';
import { coachFor, itemOf, open } from './coaches';
import type { CubeLink } from './link';
import { halfOf } from './solving';
import type { Training } from './training';
import { type NextUp, type Walk, doneOf, endOf, handLesson, lastTurn, turnsIn } from './walks';

export interface StuckOptions {
  ask: AskCoach;
  cues: Pick<Cues, 'settings' | 'talk' | 'listen'>;
  link: Pick<CubeLink, 'hold' | 'asked'>;
  /** What's known about them. Null while that isn't loaded. */
  training: () => Pick<Training, 'records' | 'taught'> | null;
}

/** Without a turn for this long: before the first one, in the cross, looking for a pair, looking at a case, in the middle of its algorithm, and at one they know well. */
const STUCK_MS = { ready: 20_000, cross: 4_000, f2l: 6_000, seeing: 4_000, turning: 3_000, known: 7_000 };
/** Whoever is being told what to turn, and turns nothing for this long, may not have heard it. But not for ever. */
const AGAIN_MS = 7_000;
const MOST_TIMES = 3;
/** Most people notice a wrong turn themselves. */
const WRONG_MS = 500;
/** More quarter turns than this that fit no way, and they're doing something else. Before the last layer there's a way on from anywhere. */
const ASTRAY = { early: 2, last: 4 };

type Step = 'cross' | 'f2l' | 'oll' | 'pll';
/** What they're at. */
interface Met {
  step: Step;
  /** What it's called, or what to look for. */
  name: string;
  spoken: string;
  isDone: Goal;
  follower: Follower;
  /** The way from where the follower began. */
  walk: () => Walk;
  /** Its turns in the pieces that go in one breath. */
  bites: () => readonly Bite[];
  /** In the last layer. */
  item?: ItemId;
  /** What there is to see, before the first turn. */
  see?: () => Highlight;
}

interface LastCase { item: ItemId; name: string; spoken: string; goal: Goal; see?: Highlight }
/** For the first of two looks: which edges are yellow. The corners don't matter yet. */
const EDGES: Highlight = { colour: 'D', pieces: ['D', 'DF', 'DR', 'DB', 'DL'] };

/**
 * Follows a whole solve. Once someone seems stuck, it says what comes next in a word or two and shows the way there.
 * "Help" gives the turns, one small pattern at a time, and waits until each is done. "Hint" gives one idea instead.
 * Whoever says so hears it as well. Whoever taps a button only sees it. With the voice off, nobody hears anything.
 */
export class Stuck {
  /** What they're stuck on, from when they seemed to be. Empty otherwise. */
  readonly name = signal('');
  /** The idea, once they asked for that. It takes the place of the turns. */
  readonly hint = signal('');
  /** What to look at, until their next turn: what tells the case, or what the idea is about. */
  readonly lit = signal<Highlight | null>(null);
  /** The way on, and how many of its turns are done. */
  readonly shown = signal<{ walk: Walk; done: number } | null>(null);
  /** The next turn of it in cube names, or the one that takes back a wrong one. */
  readonly next = signal<StripTurn | undefined>(undefined);
  /** The turns are being given, a pattern at a time. */
  readonly helping = signal(false);
  /** The pattern that's due. */
  readonly pattern = signal<{ turns: readonly string[]; done: number } | null>(null);
  /** It said something in this solve, or in the one that just ended. */
  readonly spoke = signal(false);

  private readonly helped = new Set<Step>();
  /** The cube as it is. Empty outside a solve. */
  private state = '';
  private isReady = false;
  private hadCross = false;
  private met: Met | null = null;
  /** Where they are in it, whether that's in view or not. */
  private at: { walk: Walk; done: number } | null = null;
  /** Something else than the yellow side was turned since. */
  private begun = false;
  private astray = 0;
  /** They asked out loud, so it answers out loud. */
  private isAloud = false;
  /** What was said last: which part of the way, how often, and whether it's time to say it again. */
  private said = '';
  private times = 0;
  private isDue = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: StuckOptions) {
    // The letters are only right for how it's held.
    effect(() => { if (options.link.hold.value) untracked(() => { this.turnedRound(); if (this.at) this.show(); }); });
  }

  /** The steps in which turns were shown in this solve. */
  get helpedWith(): Step[] { return [...this.helped]; }

  /** The scramble is done, and they're looking at the cross. */
  ready(state: string): void {
    [this.state, this.isReady, this.hadCross, this.spoke.value] = [state, true, false, false];
    // Whoever wants to know now needn't wait.
    this.listen();
    this.update();
  }

  /** One turn of a running solve, in cube names, and the cube after it. */
  turn(turn: Turn, state: string): void {
    if (this.isReady && !this.met) this.options.cues.listen(null);
    [this.state, this.isReady, this.lit.value] = [state, false, null];
    if (crossDone(state)) this.hadCross = true;
    const { met } = this;
    met?.follower.follow(turn);
    this.astray = met?.follower.isOff ? this.astray + 1 : 0;
    if (turn.face !== SOLVING_HOLD.up) this.begun = true;
    if (met && isEarly(met)) {
      if (met.isDone(state)) this.forget();
      else if (this.astray > ASTRAY.early) return void this.again();
    }
    this.lookAtTop(state);
    if (this.met && !isEarly(this.met) && !this.helping.peek() && this.astray > ASTRAY.last) {
      // Back among the pairs, or doing something of their own.
      if (crossDone(state) && !f2lSolved(state)) this.forget();
      else this.forgetName();
    }
    this.update();
  }

  /** Turns were lost, and this is how the cube really is. */
  startFrom(state: string): void {
    this.forget();
    this.state = state;
    if (crossDone(state)) this.hadCross = true;
    this.lookAtTop(state);
    this.update();
  }

  /** They want the turns read out. */
  help(isAloud = false): void {
    if (this.helping.peek() && (this.isAloud || !isAloud)) return;
    this.answer(isAloud);
    batch(() => { [this.helping.value, this.hint.value, this.lit.value] = [true, '', null]; });
    if (!this.met) return void this.lookFor();
    this.helped.add(this.met.step);
    this.name.value = this.met.name;
    this.update();
  }

  /** They'd rather find it themselves. */
  async giveHint(isAloud = false): Promise<void> {
    if (!this.met) await this.lookFor();
    const { met } = this;
    if (!met || this.helping.peek()) return;
    this.answer(isAloud);
    this.name.value = met.name;
    const walk = met.walk();
    const idea = hintIn(walk, doneOf(turnsIn(walk), met.follower.way?.done ?? 0));
    batch(() => { [this.hint.value, this.lit.value] = [idea.text, (!this.begun && met.see?.()) || idea.lit]; });
    this.show();
    if (isAloud) this.speak(idea.text);
  }

  /** Whoever taps is answered without a sound, and may still say it instead. */
  private answer(isAloud: boolean): void {
    this.isAloud = isAloud;
    if (isAloud) return this.options.cues.listen(null);
    this.options.cues.talk('');
    this.listen();
  }

  /** The solve has ended. */
  over(): void {
    this.forget();
    if (this.isReady) this.options.cues.listen(null);
    this.helped.clear();
    [this.state, this.isReady, this.hadCross] = ['', false, false];
  }

  private get front(): Hold['front'] {
    const hold = this.options.link.hold.peek();
    return hold?.up === SOLVING_HOLD.up ? hold.front : SOLVING_HOLD.front;
  }

  /** A case comes up as soon as the first two layers are whole. */
  private lookAtTop(state: string): void {
    if (!f2lSolved(state)) return;
    const { met } = this;
    // An algorithm may pass through whole layers on its way.
    const isOnTheWay = met && !isEarly(met) && !met.follower.isOff && !met.isDone(state) && (this.begun || this.helping.peek());
    if (isOnTheWay) return;
    const next = this.caseOn(state);
    if (!next && this.helping.peek() && met?.step === 'pll') {
      // Whoever is told every turn is told this one too.
      const walk = lastTurn(state, { up: SOLVING_HOLD.up, front: this.front });
      if (walk) return this.meet({ ...met, isDone: isSolved, ...this.along(walk, state, 'pll:0') });
    }
    if (!next || next.item !== met?.item) this.forget();
    if (next) this.meet(this.last(next, state));
  }

  private last({ item, name, spoken, goal, see }: LastCase, state: string): Met {
    const { front, options: { training } } = this;
    /** The way it was made for. */
    let made: { key: string; walk: Walk } | null = null;
    const follower = new Follower(item, coachFor(item, training()?.taught.peek()), state, goal, front);
    const walk = () => {
      const way = follower.way!;
      const key = `${way.alg} ${way.top} ${way.front} ${way.from}`;
      if (made?.key !== key) made = { key, walk: handLesson(item, way, training()?.taught.peek() ?? {}) };
      return made.walk;
    };
    return { step: kindOf(item) as Step, item, name, spoken, isDone: goal, follower, walk, bites: () => bitesFor(kindOf(item) as Step, walk()), see: () => see ?? walk().ideas[0].lit };
  }

  private meet(met: Met): void {
    [this.met, this.begun, this.astray, this.said, this.times] = [met, false, 0, '', 0];
  }

  /** An OLL that never went right in one look is done in two. A PLL is always named as it is, because that's how it's learned. */
  private caseOn(state: string): LastCase | null {
    const reading = recognise(state);
    if (!('case' in reading)) return null;
    const { step, case: { id, name, shape } } = reading;
    const item = itemOf(step, id);
    if (step === 'pll') return { item, name: `${name} perm`, spoken: `${[...name.toUpperCase()].join(' ')} perm`, goal: coachFor(item).goal(item, state) };
    const [first, second] = twoLook(state);
    if (second && this.recordOf(item)?.standing === 'never') {
      const shape = nameOf(first.id);
      return { item: itemOf(step, lookCase(first.id)), name: shape, spoken: shape === 'L' ? 'L shape' : shape, goal: (now) => f2lSolved(now) && edgesOriented(now), see: EDGES };
    }
    // A number says nothing to someone who's looking at it.
    const known = name === id ? shape : name;
    return { item, name: known, spoken: known, goal: coachFor(item).goal(item, state) };
  }

  private recordOf = (item: ItemId) => this.options.training()?.records.peek().get(item);
  private isNewish(item: ItemId): boolean {
    const record = this.recordOf(item);
    return record !== undefined && record.standing !== 'good' && !isMastered(record);
  }

  /** The cross and the pairs take a moment to work out, so that only happens for someone who's stuck. */
  private async lookFor(): Promise<void> {
    const { state, hadCross, options: { ask, link } } = this;
    if (!state || f2lSolved(state)) return this.notNow();
    const held = link.hold.peek();
    const hold = held && !hadCross && [SOLVING_HOLD.up, 'U'].includes(held.up) ? held : { up: SOLVING_HOLD.up, front: this.front };
    const next = await ask('nextUp', state, hold, hadCross).catch(console.error);
    // They've gone on in the meantime.
    if (this.state !== state || this.met) return;
    if (!next) return this.notNow();
    this.meet(this.early(next, state, hold));
    if (this.helping.peek()) this.helped.add(next.step);
    if (this.helping.peek() || this.name.peek()) {
      this.name.value = next.name;
      this.update();
    }
  }
  private notNow(): void { if (!this.met) this.helping.value = false; }

  private early({ step, name, walk }: NextUp, start: string, hold: Hold): Met {
    const left = open(start).length;
    return {
      step, name, spoken: name, ...this.along(walk, start, step === 'cross' ? 'cross:0' : 'f2l:0'),
      isDone: (state) => crossDone(state) && (step === 'cross' || open(state).length < left),
    };
  }

  /** Exactly these turns. */
  private along(walk: Walk, start: string, item: ItemId): Pick<Met, 'walk' | 'bites' | 'follower'> {
    const end = endOf(walk).state;
    const text = heldText(SOLVING_HOLD, formatTurns(turnsIn(walk).flatMap(({ turns }) => turns)));
    const coach = { goal: () => () => false, solutions: () => [text], setups: () => [], start: () => start };
    const bites = bitesFor(kindOf(item) as Step, walk);
    return { walk: () => walk, bites: () => bites, follower: new Follower(item, coach, start, (state) => state === end) };
  }

  /** From here, because they did something else. */
  private async again(): Promise<void> {
    const [helping, name] = [this.helping.peek(), this.name.peek()];
    this.met = null;
    clearTimeout(this.timer);
    if (helping) return this.lookFor();
    if (name) this.forget();
    this.update();
  }

  /** The whole cube was turned, so left and right are others now. */
  private turnedRound(): void {
    const { met } = this;
    if (!met || !this.at) return;
    const hold = this.options.link.hold.peek()!;
    const { walk, done } = this.at;
    const steps = turnsIn(walk);
    const [last, due] = [steps.slice(0, done).findLastIndex(({ turns }) => turns.length), steps.findIndex(({ turns }, i) => i >= done && turns.length)];
    // With a turn of the whole cube due, it can be either way.
    const fits = [met.walk().hold, ...steps.map((step) => step.hold)].slice(last + 1, (due < 0 ? steps.length : due) + 1);
    if (hold.up !== SOLVING_HOLD.up || fits.some(({ front, up }) => front === hold.front || up !== SOLVING_HOLD.up)) return;
    if (isEarly(met)) return void this.again();
    const same = !this.begun && this.caseOn(this.state);
    if (!same) return;
    this.meet(this.last(same, this.state));
    this.update();
  }

  private update(): void {
    clearTimeout(this.timer);
    const { met, state } = this;
    if (!state) return;
    if (this.helping.peek()) {
      if (!met?.follower.knowsAWay) return;
      this.show();
      if (this.isAloud) this.say();
    } else if (this.name.peek()) this.show();
    else if (!f2lSolved(state) && (!met || isEarly(met))) {
      this.timer = setTimeout(() => void this.offerNext(), this.isReady ? STUCK_MS.ready : STUCK_MS[this.hadCross ? 'f2l' : 'cross']);
    } else if (met?.item && met.follower.knowsAWay && this.astray <= ASTRAY.last) {
      this.timer = setTimeout(() => this.offer(), STUCK_MS[!this.isNewish(met.item) ? 'known' : this.begun ? 'turning' : 'seeing']);
    }
  }

  private async offerNext(): Promise<void> {
    if (!this.met) await this.lookFor();
    if (this.met && !this.name.peek()) this.offer();
  }

  /** Says what comes next, and has the turns ready for whoever looks. */
  private offer(): void {
    const { met } = this;
    if (!met) return;
    this.name.value = met.name;
    if (!this.begun && met.see) this.lit.value = met.see();
    this.show();
    // Turns that were in view say nothing about knowing a case.
    if (met.item) this.helped.add(met.step);
    // Whoever hasn't begun may be planning in peace.
    if (!this.isReady) this.speak(`${met.spoken}.`);
  }

  /** Listens afterwards. Not while it's talking: it would hear itself, and phones cut the sound when the microphone comes on. */
  private speak(words: string): void {
    const { met, options: { cues } } = this;
    this.spoke.value ||= cues.settings.voice;
    cues.listen(null);
    cues.talk(spokenText(words), () => { if (this.met === met && !this.helping.peek()) this.listen(); });
  }
  private listen(): void {
    this.options.cues.listen((word) => { if (word === 'help') this.help(true); else void this.giveHint(true); });
  }

  private show(): void {
    const { follower, walk: walkOf, bites } = this.met!;
    const { ahead, isOff } = follower;
    // Only someone who asked for the turns wants to know that they took another one.
    if (isOff && !this.helping.peek()) return batch(() => { [this.shown.value, this.next.value, this.pattern.value] = [null, undefined, null]; });
    const walk = walkOf();
    const steps = turnsIn(walk);
    const done = doneOf(steps, follower.way!.done);
    this.at = { walk, done };
    // An idea is there to be thought about, without the answer beside it.
    if (this.hint.peek()) return batch(() => { [this.shown.value, this.next.value, this.pattern.value, this.hint.value] = [null, undefined, null, hintIn(walk, done).text]; });
    const bite = bites().find(({ to }) => to > done);
    // Turning the whole cube has to be seen as well: its letters come before the turn that's due.
    const hold = this.options.link.hold.peek();
    let made = steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1;
    while (made < done && hold?.front === steps[made].hold.front && hold.up === steps[made].hold.up) made++;
    batch(() => {
      this.shown.value = { walk, done };
      if (bite) this.pattern.value = { turns: steps.slice(bite.from, bite.to).map(({ text }) => text), done: Math.max(0, made - bite.from) };
      const before = this.next.peek();
      this.next.value = ahead.length ? halfOf({ id: `help ${ahead.length}`, text: formatTurn(ahead[0]), wrong: isOff }, before ? [before] : []) : undefined;
    });
  }

  /** The next pattern, as soon as the one before it is done, and nothing else. */
  private say(): void {
    const { cues, link } = this.options;
    const { walk, done } = this.at!;
    const next = this.next.peek();
    const bite = this.met!.bites().find(({ to }) => to > done);
    const back = next?.wrong && heldText(link.hold.peek() ?? link.asked.peek(), next.text);
    if (!back && !bite) return;
    const what = back ? `back ${back}` : `${bite!.from}`;
    const isNew = this.said !== what;
    const tell = () => {
      const steps = turnsIn(walk);
      // Turning the whole cube goes with the turn after it. At the very end there's no need for it.
      const from = back ? 0 : Math.max(bite!.from, steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1);
      const to = steps.slice(0, bite?.to).findLastIndex(({ turns }) => turns.length) + 1;
      cues.talk(back ? `Back. ${spokenTurn(back)}.` : `${spokenTurns(steps.slice(from, to).map(({ text }) => text))}.`);
      [this.said, this.times, this.isDue] = [what, isNew ? 1 : this.times + 1, false];
      if (this.times < MOST_TIMES) this.timer = setTimeout(() => { this.isDue = true; this.update(); }, AGAIN_MS);
    };
    if (back && isNew) this.timer = setTimeout(tell, WRONG_MS);
    else if (isNew || this.isDue) tell();
    else if (this.times < MOST_TIMES) this.timer = setTimeout(() => { this.isDue = true; this.update(); }, AGAIN_MS);
  }

  private forgetName(): void {
    if (!this.name.peek()) return;
    batch(() => {
      this.name.value = this.hint.value = '';
      this.shown.value = this.lit.value = this.pattern.value = null;
      this.at = null;
      this.next.value = undefined;
    });
    this.options.cues.listen(null);
  }

  private forget(): void {
    clearTimeout(this.timer);
    const isTalking = this.name.peek() !== '' || this.helping.peek();
    this.forgetName();
    [this.helping.value, this.isAloud] = [false, false];
    if (isTalking) this.options.cues.talk('');
    [this.met, this.said, this.times, this.isDue, this.begun, this.astray] = [null, '', 0, false, false, 0];
  }
}

const isEarly = ({ item }: Met): boolean => !item;
