import { batch, signal } from '@preact/signals';
import type { Cues } from '../cues';
import { type AlgStep, SOLVING_HOLD, heldText } from '../cube/hold';
import { type Turn, formatTurn } from '../cube/state';
import { edgesOriented, f2lSolved, lookCase, nameOf, recognise, twoLook } from '../lastlayer';
import { Follower, type Goal, type ItemId, isMastered, kindOf } from '../training';
import type { StripTurn } from '../ui';
import { coachFor, itemOf } from './coaches';
import type { CubeLink } from './link';
import { halfOf } from './solving';
import type { Training } from './training';
import { type Walk, doneOf, drilled, turnsIn } from './walks';

export interface StuckOptions {
  cues: Pick<Cues, 'settings' | 'talk' | 'listen'>;
  link: Pick<CubeLink, 'hold' | 'asked'>;
  /** What's known about them. Null while that isn't loaded. */
  training: () => Pick<Training, 'records' | 'taught'> | null;
}

/** Looking at a case for this long without a turn, or stopping for this long in the middle of its algorithm. */
const STUCK_MS = { looking: 4_000, turning: 3_000 };
/** Whoever is being told what to turn, and turns nothing for this long, may not have heard it. */
const AGAIN_MS = 6_000;
/** More quarter turns than this that fit no way, and they're doing something else. */
const ASTRAY = 4;
/** What someone can keep in mind while turning. */
const MOST_AT_ONCE = 5;
const BITE = 4;

/** A case, and when it's done. */
interface Met { item: ItemId; name: string; spoken: string; goal: Goal }

/**
 * Follows the last layer of a solve. Once someone seems stuck on a case they don't know well, it says what it's called,
 * and if they ask for help, it says and shows every turn of it. Only with the voice on.
 */
export class Stuck {
  /** What the case is called, from when they seemed stuck on it. Empty otherwise. */
  readonly name = signal('');
  /** The way out, once they asked for it, and how many of its turns are done. */
  readonly shown = signal<{ walk: Walk; done: number } | null>(null);
  /** The next turn of it in cube names, or the one that takes back a wrong one. */
  readonly next = signal<StripTurn | undefined>(undefined);

  private readonly helped = new Set<'oll' | 'pll'>();
  private met: Met | null = null;
  private follower: Follower | null = null;
  /** Something else than the yellow side was turned since. */
  private begun = false;
  private astray = 0;
  private helping = false;
  /** What was said last: which part of the algorithm. */
  private said = '';
  /** The way it was made for. */
  private made: { way: string; walk: Walk } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: StuckOptions) {}

  /** The steps in which turns were shown in this solve. */
  get helpedWith(): ('oll' | 'pll')[] { return [...this.helped]; }

  /** One turn of a running solve, in cube names, and the cube after it. */
  turn(turn: Turn, state: string): void {
    const { follower, met } = this;
    follower?.follow(turn);
    this.astray = follower?.isOff ? this.astray + 1 : 0;
    if (turn.face !== SOLVING_HOLD.up) this.begun = true;
    const isWhole = f2lSolved(state);
    // An algorithm may pass through whole layers on its way.
    const isOnTheWay = follower && !follower.isOff && !met!.goal(state) && (this.begun || this.helping);
    if (isWhole && !isOnTheWay) this.meet(state);
    if (!this.helping && this.astray > ASTRAY) this.forgetName();
    this.update();
  }

  /** Turns were lost, and this is how the cube really is. */
  startFrom(state: string): void {
    this.forget();
    if (f2lSolved(state)) this.meet(state);
    this.update();
  }

  /** They asked for it. */
  help(): void {
    const { follower, met } = this;
    if (!follower?.knowsAWay || this.helping) return;
    this.helping = true;
    this.helped.add(kindOf(met!.item) as 'oll' | 'pll');
    this.options.cues.listen(null);
    this.update();
  }

  /** The solve has ended. */
  over(): void {
    this.forget();
    this.helped.clear();
  }

  private meet(state: string): void {
    const met = this.caseOn(state);
    if (!met || met.item !== this.met?.item) this.forget();
    if (!met) return;
    const { link: { hold }, training } = this.options;
    const front = hold.peek()?.up === SOLVING_HOLD.up ? hold.peek()!.front : SOLVING_HOLD.front;
    this.met = met;
    this.follower = new Follower(met.item, coachFor(met.item, training()?.taught.peek()), state, met.goal, front);
    [this.begun, this.astray, this.said] = [false, 0, ''];
  }

  /** An OLL that never went right in one look is done in two. A PLL is always named as it is, because that's how it's learned. */
  private caseOn(state: string): Met | null {
    const reading = recognise(state);
    if (!('case' in reading)) return null;
    const { step, case: { id, name } } = reading;
    const item = itemOf(step, id);
    if (step === 'pll') return { item, name: `${name} perm`, spoken: `${[...name.toUpperCase()].join(' ')} perm`, goal: coachFor(item).goal(item, state) };
    const [first, second] = twoLook(state);
    if (second && this.recordOf(item)?.standing === 'never') {
      const shape = nameOf(first.id);
      return { item: itemOf(step, lookCase(first.id)), name: shape, spoken: shape === 'L' ? 'L shape' : shape, goal: (now) => f2lSolved(now) && edgesOriented(now) };
    }
    return { item, name: nameOf(id), spoken: nameOf(id).replace('OLL', 'O L L'), goal: coachFor(item).goal(item, state) };
  }

  private recordOf = (item: ItemId) => this.options.training()?.records.peek().get(item);
  private isNewish(item: ItemId): boolean {
    const record = this.recordOf(item);
    return record !== undefined && record.standing !== 'good' && !isMastered(record);
  }

  private update(): void {
    clearTimeout(this.timer);
    const { follower, met, helping } = this;
    if (!follower || !met) return;
    if (helping) {
      this.show();
      this.say();
      this.timer = setTimeout(() => { this.said = ''; this.update(); }, AGAIN_MS);
    } else if (follower.knowsAWay && !this.name.peek() && this.astray <= ASTRAY && this.isNewish(met.item)) {
      this.timer = setTimeout(() => this.offer(), this.begun ? STUCK_MS.turning : STUCK_MS.looking);
    }
  }

  private offer(): void {
    const { options: { cues }, met } = this;
    if (!cues.settings.voice) return;
    this.name.value = met!.name;
    // Not while it's talking: it would hear itself, and phones cut the sound when the microphone comes on.
    cues.talk(`${met!.spoken}.`, () => { if (this.met === met && !this.helping) cues.listen(() => this.help()); });
  }

  private show(): void {
    const { follower, met, options: { training } } = this;
    const way = follower!.way!;
    const key = `${way.alg} ${way.top} ${way.front} ${way.from}`;
    if (this.made?.way !== key) this.made = { way: key, walk: drilled(met!.item, way, training()?.taught.peek() ?? {}) };
    const { walk } = this.made;
    const { ahead, isOff } = follower!;
    batch(() => {
      this.shown.value = { walk, done: doneOf(turnsIn(walk), way.done) };
      const before = this.next.peek();
      this.next.value = ahead.length ? halfOf({ id: `help ${ahead.length}`, text: formatTurn(ahead[0]), wrong: isOff }, before ? [before] : []) : undefined;
    });
  }

  /** The next few turns, as soon as the ones before them are done. */
  private say(): void {
    const { cues, link } = this.options;
    const { walk, done } = this.shown.peek()!;
    const next = this.next.peek();
    if (next?.wrong) {
      const back = heldText(link.hold.peek() ?? link.asked.peek(), next.text);
      this.said = `back ${back}`;
      return cues.talk(`Go back. ${spokenTurn(back)}.`);
    }
    const bite = bitesOf(walk).find(({ to }) => to > done);
    if (!bite || this.said === `${bite.from}`) return;
    this.said = `${bite.from}`;
    const steps = turnsIn(walk);
    // Turning the whole cube goes with the turn after it.
    const from = Math.max(bite.from, steps.slice(0, done).findLastIndex(({ turns }) => turns.length) + 1);
    cues.talk(`${steps.slice(from, bite.to).map(({ text }) => spokenTurn(text)).join(', ')}.`);
  }

  private forgetName(): void {
    if (!this.name.peek()) return;
    this.name.value = '';
    this.options.cues.listen(null);
  }

  private forget(): void {
    clearTimeout(this.timer);
    const isKnown = this.name.peek() !== '';
    batch(() => {
      this.forgetName();
      this.shown.value = null;
      this.next.value = undefined;
    });
    if (isKnown || this.helping) this.options.cues.talk('');
    [this.met, this.follower, this.made, this.helping, this.said, this.begun, this.astray] = [null, null, null, false, '', false, 0];
  }
}

/** The turns of a walk, a few at a time, as places in all of them. */
export function bitesOf(walk: Walk): { from: number; to: number }[] {
  const lengths = walk.ideas.map(({ turns }) => turns.length).filter((length) => length).flatMap((length) => {
    const parts = length > MOST_AT_ONCE ? Math.ceil(length / BITE) : 1;
    return Array.from({ length: parts }, (_, i) => Math.round(((i + 1) * length) / parts) - Math.round((i * length) / parts));
  });
  // The turn that lines it up isn't worth a stop.
  if (lengths.length > 1 && lengths[0] === 1) lengths.splice(0, 2, 1 + lengths[1]);
  let from = walk.before.length;
  return lengths.map((length) => ({ from, to: (from += length) }));
}

/** Turning the whole cube. */
const WHOLE: Record<string, string> = {
  x: 'roll it away from you', "x'": 'roll it toward you', x2: 'roll it over',
  y: 'bring the right side to the front', "y'": 'bring the left side to the front', y2: 'bring the back to the front',
  z: 'tip it to the right', "z'": 'tip it to the left', z2: 'turn it upside down',
};

/** A turn as it's said: R prime, wide R, U two. */
export function spokenTurn(text: AlgStep['text']): string {
  const [turn, half, prime] = [text.replace(/w/, ''), text.includes('2'), text.includes("'")];
  const letter = turn[0];
  if (/[xyz]/.test(letter)) return WHOLE[`${letter}${half ? '2' : prime ? "'" : ''}`];
  const isWide = text.includes('w') || /[rludfb]/.test(letter);
  return `${isWide ? 'wide ' : ''}${letter.toUpperCase()}${half ? ' two' : prime ? ' prime' : ''}`;
}
