import { type ReadonlySignal, batch, effect, signal, untracked } from '@preact/signals';
import type { Cues } from '../cues';
import { type AlgStep, type Hold, SOLVING_HOLD, heldText } from '../cube/hold';
import { type Turn, applyTurns, formatTurn, formatTurns, isSolved } from '../cube/state';
import { crossDone, pairName } from '../f2l';
import { cornersPlaced, edgesOriented, f2lSolved, lookCase, nameOf, oriented, recognise, twoLook } from '../lastlayer';
import { Follower, type Goal, type ItemId, isMastered, kindOf } from '../training';
import type { StripTurn } from '../ui';
import type { Highlight, Unshown } from '../view3d';
import type { AskCoach } from './answers';
import { type Bite, bitesFor, hintIn, ideaAt, spokenBite, spokenText, spokenTurn } from './bites';
import { coachFor, itemOf, open } from './coaches';
import { soonDone } from './coming';
import type { CubeLink } from './link';
import type { Helper } from './settings';
import { halfOf } from './solving';
import type { Training } from './training';
import { backAsOne, backAsWide, backText, type CrossOrder, type NextOnCube, type NextUp, type Walk, doneOf, edgeName, endOf, handLesson, lastTurn, litNow, nextOnCube, unshownOnCube, pictureOf, turnsIn } from './walks';

export interface StuckOptions {
  ask: AskCoach;
  cues: Pick<Cues, 'talk' | 'finish' | 'isTalking' | 'listen'>;
  link: Pick<CubeLink, 'hold' | 'asked'> & Partial<Pick<CubeLink, 'wide'>>;
  /** What's known about them. Null while that isn't loaded. */
  training: () => (Pick<Training, 'records' | 'taught'> & Partial<Pick<Training, 'path'>>) | null;
  /** Whether it may speak first. */
  helper: ReadonlySignal<Helper>;
}

/** With the helper on for when they're stuck, without a turn for this long: in the cross, looking for a pair, looking at a case, in the middle of its algorithm, and at one they know well. */
const STUCK_MS = { cross: 4_000, f2l: 6_000, seeing: 4_000, turning: 3_000, known: 7_000 };
/** More pairs than there are. */
const NONE = 5;
/** An algorithm can pass through a case on its way. */
const NAME_MS = 400;
/** Whoever is being told what to turn, and turns nothing for this long, may not have heard it. But not for ever. */
const AGAIN_MS = 7_000;
const MOST_TIMES = 3;
/** Most people notice a wrong turn themselves. */
const WRONG_MS = 500;
/** More quarter turns than this that fit no way, and there's a better way on from here than taking them all back. */
const ASTRAY = { early: 2, last: 8 };
/** Whoever doesn't look at any turns, and does this many of their own, has another way in mind. */
const OWN_WAY = 4;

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
  /** Where its pieces go, for whoever is led through it. */
  picture?: () => Highlight;
}

interface LastCase { item: ItemId; name: string; spoken: string; goal: Goal; see?: Highlight }
/** For the first of two looks at a PLL, where the corners belong, and at an OLL, which edges are yellow. The others don't matter yet. */
const CORNERS: Highlight = { pieces: ['D', 'DFR', 'DRB', 'DBL', 'DLF'] };
const EDGES: Highlight = { colour: 'D', pieces: ['D', 'DF', 'DR', 'DB', 'DL'] };

/**
 * Follows a whole solve without a word, and knows at any moment what comes next. Only whoever asks is told.
 * "Hint" gives the idea, and fades the cube to what it's about. "Help" gives the turns, one small pattern at a time,
 * and waits until each is done. They stay in view until the step is. The cross and the pairs aren't learned by their
 * turns, so there it tells turn by turn what happens and where the pieces go, on the cube as well.
 * With the helper on it speaks first: just before a step is done it says what to look for next, or it helps only after
 * a while without a turn.
 * Whoever says it hears the answer as well. Whoever taps a button only sees it. With the voice off, nobody hears anything.
 */
export class Stuck {
  /** What comes next, once they asked. Empty until then, and again when it's done. */
  readonly name = signal('');
  /** The idea, if they asked for that. */
  readonly hint = signal('');
  /** What to look at, until their next turn: what tells the case, or what the idea is about. */
  readonly lit = signal<Highlight | null>(null);
  /** The way on, if they asked for the turns, and how many of them are done. */
  readonly shown = signal<{ walk: Walk; done: number } | null>(null);
  /** The next turn of it in cube names, or the one that takes back a wrong one. */
  readonly next = signal<StripTurn | undefined>(undefined);
  /** It's the cross or a pair: every turn has its own idea, and the cube shows where the pieces go. */
  readonly byIdea = signal(false);
  /** The turns are being given, a pattern at a time. */
  readonly helping = signal(false);
  /** All of its turns in patterns, and how many are done. */
  readonly alg = signal<{ patterns: readonly (readonly string[])[]; done: number } | null>(null);
  /** They asked for something in this solve, or in the one that just ended. */
  readonly asked = signal(false);

  /** With the helper on: what to look for next, before it's time for that. */
  readonly coming = signal('');
  /** Led through every step, before the first turn: the whole cross to think through, and which of its edges is looked at. */
  readonly plan = signal<CrossOrder | null>(null);
  readonly planAt = signal(0);

  private readonly helped = new Set<Step>();
  /** Counts the turns, for whoever has to look again after each. */
  private readonly turned = signal(0);
  /** The cube as it is. Empty outside a solve. */
  private state = '';
  private hadCross = false;
  private met: Met | null = null;
  /** Where they are in it, whether that's in view or not. */
  private at: { walk: Walk; done: number } | null = null;
  /** Something else than the yellow side was turned since. */
  private begun = false;
  /** Anything was turned since the scramble, and the plan was said. */
  private moved = false;
  private planSaid = false;
  private astray = 0;
  /** They asked out loud, so it answers out loud. */
  private isAloud = false;
  /** They asked for the turns of this step. */
  private isShowing = false;
  /** Nobody asked for them. */
  private isOffered = false;
  /** The case that was named last. */
  private told = '';
  /** How many pairs were left when it last said which one is next. Each time that's one less, it says so once. */
  private toldLeft = NONE;
  /** How many pairs were open the last time the cross was whole. */
  private left = 4;
  /** What was called by its name last, and what was said about a pattern. */
  private called = '';
  private explained = '';
  /** What was said last: which part of the way, how often, and whether it's time to say it again. */
  private said = '';
  private times = 0;
  private isDue = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: StuckOptions) {
    effect(() => { const { on, when } = options.helper.value; untracked(() => this.coachedAs(on ? when : null)); });
    // The letters are only right for how it's held.
    effect(() => { if (options.link.hold.value) untracked(() => { this.turnedRound(); if (this.at) this.show(); }); });
  }

  /** The steps in which turns were shown in this solve. */
  get helpedWith(): Step[] { return [...this.helped]; }

  /** The scramble is done, and they're looking at the cross. */
  ready(state: string): void {
    [this.state, this.hadCross, this.asked.value, this.coming.value, this.left] = [state, false, false, '', 4];
    [this.told, this.toldLeft, this.moved, this.planSaid] = ['', NONE, false, false];
    this.listen();
    if (this.leads) this.lead();
  }

  /** Another edge of the plan: its place on the cube, and what gets it there. Nothing is turned for that. */
  lookAt(edge: number): void {
    const planned = this.plan.peek()?.edges[edge];
    if (!planned || this.planAt.peek() === edge) return;
    batch(() => { [this.planAt.value, this.lit.value] = [edge, planned.lit]; });
  }

  /** One turn of a running solve, in cube names, and the cube after it. */
  turn(turn: Turn, state: string): void {
    try { this.take(turn, state); } finally { this.turned.value++; }
  }

  private take(turn: Turn, state: string): void {
    this.state = state;
    // The plan was for before. From here every turn has its own idea.
    [this.moved, this.plan.value] = [true, null];
    if (!this.isTold) this.lit.value = null;
    if (crossDone(state)) this.hadCross = true;
    const { met } = this;
    const [undo] = met?.follower.isOff ? met.follower.ahead : [];
    met?.follower.follow(turn);
    const isBack = undo?.face === turn.face && (undo.quarters === 2 || undo.quarters === turn.quarters);
    this.astray = met?.follower.isOff ? Math.max(1, this.astray + (isBack ? -1 : 1)) : 0;
    if (turn.face !== SOLVING_HOLD.up) this.begun = true;
    if (met && isEarly(met)) {
      if (met.isDone(state)) this.forget();
      // Someone who's only looking turns the top this way and that. What's in view has to be true from here.
      else if (this.astray > ASTRAY.early || (this.astray && !this.isAsked && (met.step === 'cross' || crossDone(state)))) return void this.again();
    }
    this.lookAtTop(state);
    if (this.met && !isEarly(this.met)) {
      if (this.isAsked && this.astray > ASTRAY.last) return void this.again();
      // Back among the pairs.
      if (!this.isAsked && this.astray > (this.isOffered ? ASTRAY.last : OWN_WAY) && crossDone(state) && !f2lSolved(state)) this.forget();
    }
    this.update();
  }

  /** Turns were lost, and this is how the cube really is. */
  startFrom(state: string): void {
    this.forget();
    [this.state, this.moved] = [state, true];
    if (crossDone(state)) this.hadCross = true;
    this.lookAtTop(state);
    this.update();
    this.turned.value++;
  }

  private get leads(): boolean {
    const { on, when } = this.options.helper.peek();
    return on && when === 'every';
  }
  /** Through every step, from the first one on. */
  private lead(): void {
    if (this.helping.peek()) return;
    const asked = this.asked.peek();
    this.help(true);
    // Nobody did.
    this.asked.value = asked;
  }

  /** They chose another way to be coached, or none. */
  private coachedAs(when: Helper['when'] | null): void {
    if (!this.state) return;
    if (when === 'every') return this.lead();
    this.forget();
    this.coming.value = '';
    if (when) this.update();
  }

  /** The voice was switched on again. */
  sayAgain(): void {
    if (!this.helping.peek() || !this.at) return;
    [this.isAloud, this.said, this.planSaid] = [true, '', false];
    this.update();
  }

  /** They want the turns read out. */
  help(isAloud = false): void {
    if (this.helping.peek() && (this.isAloud || !isAloud)) return;
    this.answer(isAloud);
    this.lookAgain();
    [this.helping.value, this.isShowing] = [true, true];
    const { met } = this;
    if (!met) return void this.lookFor();
    this.helped.add(met.step);
    this.name.value = met.name;
    if (!this.begun && met.see) this.lit.value = (met.picture ?? met.see)();
    this.update();
  }

  /** They've seen enough. */
  hide(): void {
    this.options.cues.talk('');
    this.forget();
  }

  /** All of it at once is enough. */
  stopHelp(): void {
    this.answer(false);
    this.helping.value = false;
    this.update();
  }

  /** They'd rather find the turns themselves. */
  async giveHint(isAloud = false): Promise<void> {
    this.lookAgain();
    if (!this.met) await this.lookFor();
    const { met } = this;
    if (!met) return;
    if (!this.helping.peek()) this.answer(isAloud);
    this.name.value = met.name;
    const walk = met.walk();
    const done = doneOf(turnsIn(walk), met.follower.way?.done ?? 0);
    const [idea, due] = [(met.step === 'cross' ? ideaAt : hintIn)(walk, done), ideaAt(walk, done)];
    batch(() => { [this.hint.value, this.lit.value] = [idea.text, (!this.begun && met.see?.()) || (isEarly(met) ? litNow(due, met.follower) : idea.lit)]; });
    this.show();
    if (isAloud) this.tell(() => (this.met && this.hint.peek() ? this.introduce(this.explained = this.hint.peek()) : ''));
  }

  /** Before the first answer: how they hold it now, or where they are by now, may not be what it was. */
  private lookAgain(): void {
    if (this.astray > ASTRAY.last) [this.met, this.astray] = [null, 0];
    if (!this.name.peek() && !this.begun) this.lookAtTop(this.state);
  }

  /** Whoever taps is answered without a sound, and may still say it instead. */
  private answer(isAloud: boolean): void {
    [this.isAloud, this.asked.value, this.isOffered] = [isAloud, true, false];
    if (!isAloud) this.options.cues.talk('');
  }

  /** The solve has ended. */
  over(): void {
    this.state = '';
    this.forget();
    this.options.cues.listen(null);
    this.helped.clear();
    [this.hadCross, this.coming.value, this.lit.value] = [false, '', null];
  }

  /** What's done with each turn is told with it. A pair that nobody asked about is only named. */
  private get isTold(): boolean { return this.isShowing && (this.met?.step === 'cross' || (this.met?.step === 'f2l' && !this.isOffered)); }
  /** They want the turns of this step. */
  private get isAsked(): boolean { return this.isShowing && !this.isOffered; }

  private get front(): Hold['front'] {
    const hold = this.options.link.hold.peek();
    return hold?.up === SOLVING_HOLD.up ? hold.front : SOLVING_HOLD.front;
  }

  /** A case comes up as soon as the first two layers are whole. */
  private lookAtTop(state: string): void {
    if (!f2lSolved(state)) return;
    const { met } = this;
    // An algorithm may pass through whole layers on its way.
    const isOnTheWay = met && !isEarly(met) && !met.follower.isOff && !met.isDone(state) && (this.begun || this.isShowing);
    if (isOnTheWay) return;
    const next = this.caseOn(state);
    if (!next && this.isShowing && met?.step === 'pll') {
      // Whoever is shown every turn is shown this one too.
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
    return { step: kindOf(item) as Step, item, name, spoken, isDone: goal, follower, walk, bites: () => bitesFor(kindOf(item) as Step, walk()), see: () => see ?? walk().ideas[0].lit,
      ...(kindOf(item) === 'pll' && { picture: () => pictureOf(walk(), see?.pieces) }) };
  }

  private meet(met: Met): void {
    [this.met, this.begun, this.astray, this.said, this.times, this.explained] = [met, false, 0, '', 0, ''];
    this.byIdea.value = isEarly(met);
  }

  /** One that never went right in one look is done in two. Training is where new ones are learned. */
  private caseOn(state: string): LastCase | null {
    const reading = recognise(state);
    if (!('case' in reading)) return null;
    const { step, case: { id, name, shape } } = reading;
    const item = itemOf(step, id);
    const [first, second] = twoLook(state);
    // A perm is one look once it's known or being learned. One that waits its turn on the way to full PLL isn't yet.
    const waits = this.options.training()?.path?.peek().some((one) => one.item === item && one.is === 'later');
    const isTwo = second && (waits || this.recordOf(item)?.standing === 'never');
    if (step === 'pll') {
      const perm = (which: string) => ({ name: `${which} perm`, spoken: `${[...which.toUpperCase()].join(' ')} perm` });
      if (isTwo) return { item: itemOf(step, first.id), ...perm(nameOf(first.id)), goal: (now) => f2lSolved(now) && oriented(now) && cornersPlaced(now), see: CORNERS };
      return { item, ...perm(name), goal: coachFor(item).goal(item, state) };
    }
    if (isTwo) {
      // L alone is a turn.
      const shape = nameOf(first.id).replace(/^L$/, 'L shape');
      return { item: itemOf(step, lookCase(first.id)), name: shape, spoken: shape, goal: (now) => f2lSolved(now) && edgesOriented(now), see: EDGES };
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

  /** The cross and the pairs take a moment to work out, so that only happens for someone who asks. */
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
    const order = (this.leads && !this.moved && next.order) || null;
    // Held another way round, it's the same cross, and they were looking at one of its edges.
    const looked = this.plan.peek()?.edges[this.planAt.peek()]?.edge;
    const at = order?.edges.findIndex(({ edge, isIn }) => (looked ? edge === looked : !isIn)) ?? 0;
    batch(() => { [this.plan.value, this.planAt.value] = [order, Math.max(0, at)]; });
    if (this.isAsked) this.helped.add(next.step);
    if (this.helping.peek() || this.name.peek()) {
      this.name.value = next.name;
      this.update();
    }
  }
  private notNow(): void {
    if (this.met) return;
    [this.helping.value, this.isShowing] = [false, false];
    this.forgetName();
  }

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

  /** From here, because they did something else. What's in view stays there until the new way is known. */
  private async again(): Promise<void> {
    this.met = null;
    this.astray = 0;
    clearTimeout(this.timer);
    if (this.helping.peek() || this.name.peek()) return this.lookFor();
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
    else if (this.options.helper.peek().on) {
      if (this.leads) this.lead();
      else if (this.options.helper.peek().when === 'stuck') this.waitUntilStuck();
      else this.lookAhead();
    }
  }

  private waitUntilStuck(): void {
    const { met, state } = this;
    if (!f2lSolved(state) && (!met || isEarly(met))) {
      this.timer = setTimeout(async () => {
        if (!this.met) await this.lookFor();
        if (!this.name.peek()) this.offer();
      }, STUCK_MS[this.hadCross ? 'f2l' : 'cross']);
    } else if (met?.item && met.follower.knowsAWay && this.astray <= OWN_WAY) {
      this.timer = setTimeout(() => this.offer(), STUCK_MS[!this.isNewish(met.item) ? 'known' : this.begun ? 'turning' : 'seeing']);
    }
  }

  /** Says what comes next, and has the turns ready for whoever looks. */
  private offer(): void {
    const { met } = this;
    if (!met) return;
    [this.name.value, this.isShowing, this.isOffered] = [met.name, true, true];
    if (!this.begun && met.see) this.lit.value = met.see();
    this.show();
    // Turns that were in view say nothing about knowing a case.
    if (met.item) this.helped.add(met.step);
    this.called = met.spoken;
    this.tell(() => (!this.isOffered || this.called !== met.spoken ? '' : this.isTold ? this.hint.peek() : `${met.spoken}.`));
  }

  /** While the hands put one pair in, the eyes can look for the next. So that's when it says which. A case is named as soon as it's there to see. */
  private lookAhead(): void {
    const { state, met } = this;
    // In the middle of an algorithm, pairs come out and go back in.
    if (met?.item && !f2lSolved(state)) return;
    if (f2lSolved(state)) {
      if (this.told !== met?.item) this.coming.value = '';
      if (!met?.item || this.begun || this.told === met.item) return;
      this.timer = setTimeout(() => {
        this.told = met.item!;
        batch(() => { [this.coming.value, this.lit.value] = [met.name, met.see?.() ?? null]; });
        this.tell(() => (this.met?.item === met.item && !this.begun && !this.name.peek() ? `${met.spoken}.` : ''));
      }, NAME_MS);
      return;
    }
    if (crossDone(state)) this.left = open(state).length;
    // If it wasn't clear before that a pair was going in, it's still worth saying after.
    const [soon, isOpen] = [soonDone(state, this.hadCross, this.left), (now: string) => this.isOpen(now)];
    // Another one than they were told to look for may lie ready as well. If they do put that in, it's soon enough to say more once it is.
    const after = (this.coming.peek() ? soon.find((then) => !isOpen(then)) : soon[0]) ?? (crossDone(state) ? state : null);
    if (!after) return;
    if (f2lSolved(after)) {
      // Nothing more to look for: the last one lies ready.
      if (!isOpen(state) && crossDone(state)) this.coming.value = '';
      return;
    }
    const { length } = open(after);
    // They put in the one that was to come after it.
    const isIn = after === state && length === this.toldLeft && !isOpen(state);
    if (length < this.toldLeft || isIn) void this.sayWhatsNext(after);
  }

  /** The pair they were told to look for isn't in yet. */
  private isOpen(state: string): boolean { return open(state).some((slot) => this.coming.peek().includes(`${pairName(slot)} pair`)); }

  private async sayWhatsNext(after: string): Promise<void> {
    const { length: left } = open(after);
    this.toldLeft = left;
    const next = await this.options.ask('nextUp', after, { up: SOLVING_HOLD.up, front: this.front }, true).catch(console.error);
    // The solve is over, that pair is in as well, or they've asked in the meantime.
    if (!next || !this.state || this.toldLeft !== left || open(this.state).length < left || this.name.peek()) return;
    const coming = this.coming.value = `Look for the ${next.name[0].toLowerCase()}${next.name.slice(1)}`;
    this.tell(() => (this.coming.peek() === coming && this.state && this.isOpen(this.state) && !this.name.peek() ? `${coming}.` : ''));
  }

  /** Another line may have to end first, so `words` tells what's right by then. */
  private tell(words: () => string): void { this.options.cues.talk(() => spokenText(words())); }
  /** What it's about comes first, once. */
  private introduce(words: string): string {
    const { spoken } = this.met!;
    const isKnown = this.called === spoken;
    this.called = spoken;
    return isKnown ? words : `${spoken}. ${words}`;
  }
  /** What a pattern is about comes before its turns, but the same thing never twice in a row. */
  private news(words: string): string {
    if (isEarly(this.met!) || words === this.explained) return '';
    return this.explained = words;
  }
  /** From the scramble to the end of the solve. It never says these words itself, so it can't hear itself ask. */
  private listen(): void {
    this.options.cues.listen((word) => { if (word === 'help') this.help(true); else void this.giveHint(true); });
  }

  /** The next turn as the cube shows it: a turn of the middle layer is one arrow. */
  onCube(): NextOnCube {
    // While the cross is thought through, the cube shows where an edge goes, and no turn.
    if (this.plan.value) return nextOnCube(undefined, []);
    const { value: turn } = this.next;
    // Asked again after every turn, also while nothing of it is in view.
    void this.turned.value;
    const { met, at } = this;
    if (turn && met?.follower && at) return nextOnCube(turn, met.follower.ahead, turnsIn(at.walk), met.follower.way?.done);
    const unshown = this.unshown();
    return { ...nextOnCube(turn, []), ...(unshown && { unshown }) };
  }

  /** In the last layer, with nobody asking: the algorithm is followed all the same, so the picture knows a turn of the middle layer when it comes. */
  private unshown(): Unshown | undefined {
    const { met } = this;
    if (!met || isEarly(met) || !met.follower.knowsAWay) return undefined;
    return unshownOnCube(met.follower.ahead, turnsIn(met.walk()), met.follower.way?.done, met.follower.isOff);
  }

  private show(): void {
    const { follower, walk: walkOf, bites } = this.met!;
    const { ahead, isOff } = follower;
    const walk = walkOf();
    const steps = turnsIn(walk);
    const done = doneOf(steps, follower.way!.done);
    this.at = { walk, done };
    const all = bites();
    // Turning the whole cube has to be seen as well: its letters come before the turn that's due.
    const hold = this.options.link.hold.peek();
    let made = steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1;
    while (made < done && hold?.front === steps[made].hold.front && hold.up === steps[made].hold.up) made++;
    batch(() => {
      const isCross = this.met!.step === 'cross';
      if (isCross || this.isTold) {
        const idea = ideaAt(walk, done);
        if (isCross) this.name.value = edgeName(idea);
        if (this.isTold || this.hint.peek()) this.hint.value = idea.text;
        if (this.isTold) this.lit.value = isOff ? null : litNow(idea, follower);
      } else if (this.hint.peek() || this.isAsked) this.hint.value = hintIn(walk, done).text;
      if (!this.isShowing) return;
      this.shown.value = { walk, done };
      this.alg.value = { patterns: all.map(({ from, to }) => steps.slice(from, to).map(({ text }) => text)), done: made - (all[0]?.from ?? 0) };
      const before = this.next.peek();
      // It stays in view, but nobody who has another way in mind has to take that back.
      const isOwn = this.isOffered && this.astray > OWN_WAY;
      this.next.value = ahead.length && !isOwn ? backAsOne(halfOf({ id: `help ${ahead.length}`, text: formatTurn(ahead[0]), wrong: isOff }, before ? [before] : []), ahead, follower.astray, steps.some(({ middle, wide }) => middle || wide)) : undefined;
      const planned = this.plan.peek()?.edges[this.planAt.peek()];
      if (planned) this.lit.value = planned.lit;
    });
  }

  /** The next pattern, or in the cross and in a pair what the next turn does, as soon as the one before it is done, and nothing else. */
  private say(): void {
    const { cues, link } = this.options;
    const { walk, done } = this.at!;
    const next = this.next.peek();
    const bite = this.met!.bites().find(({ to }) => to > done);
    const back = next?.wrong && backText(link.hold.peek() ?? link.asked.peek(), backAsWide(next, link.wide?.peek() ?? null));
    if (!back && !bite) return;
    const idea = !back && this.isTold ? ideaAt(walk, done).text : '';
    const what = back ? `back ${back}` : idea ? `${done}` : `${bite!.from}`;
    const isNew = this.said !== what;
    const again = () => {
      this.timer = setTimeout(() => {
        if (cues.isTalking) return again();
        this.isDue = true;
        this.update();
      }, AGAIN_MS);
    };
    const tell = () => {
      [this.said, this.times, this.isDue] = [what, isNew ? 1 : this.times + 1, false];
      cues.talk(() => {
        if (!this.isStill(what)) return '';
        // The cross's ideas say which edge it is. The plan for all of it comes before the first one, once.
        if (idea) return spokenText(`${this.planOnce()}${this.met!.step === 'cross' ? idea : this.introduce(idea)}`);
        return back ? `Back. ${spokenTurn(back)}.` : this.introduce(spokenBite(this.news(hintIn(walk, this.at!.done).text), due(turnsIn(walk), this.at!.done)));
      });
      if (this.times < MOST_TIMES) again();
    };
    const due = (steps: readonly AlgStep[], done: number) => {
      // Turning the whole cube goes with the turn after it. At the very end there's no need for it.
      const from = Math.max(bite!.from, steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1);
      const to = steps.slice(0, bite!.to).findLastIndex(({ turns }) => turns.length) + 1;
      return steps.slice(from, to).map(({ text }) => text);
    };
    if (back && isNew) this.timer = setTimeout(tell, WRONG_MS);
    else if (isNew || this.isDue) tell();
    else if (this.times < MOST_TIMES) again();
  }

  private planOnce(): string {
    const plan = this.plan.peek();
    if (!plan || this.planSaid) return '';
    this.planSaid = true;
    return `${plan.spoken} `;
  }

  /** Nothing else has come up since. If something has, this is told again once it's due again. */
  private isStill(what: string): boolean {
    const { next: { value: next }, options: { link } } = this;
    if (this.said !== what) return false;
    if (next?.wrong ? what === `back ${backText(link.hold.peek() ?? link.asked.peek(), backAsWide(next, link.wide?.peek() ?? null))}` : !what.startsWith('back')) return true;
    this.said = '';
    return false;
  }

  private forgetName(): void {
    if (!this.name.peek()) return;
    batch(() => {
      this.name.value = this.hint.value = '';
      this.shown.value = this.lit.value = this.alg.value = null;
      this.at = null;
      this.next.value = undefined;
    });
  }

  private forget(): void {
    clearTimeout(this.timer);
    const isTalking = this.name.peek() !== '' || this.helping.peek();
    this.forgetName();
    [this.helping.value, this.isAloud, this.isShowing, this.isOffered, this.called, this.plan.value] = [false, false, false, false, '', null];
    if (isTalking) this.options.cues.finish();
    [this.met, this.said, this.times, this.isDue, this.begun, this.astray] = [null, '', 0, false, false, 0];
  }
}

const isEarly = ({ item }: Met): boolean => !item;
