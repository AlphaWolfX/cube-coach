import { type ReadonlySignal, batch, computed, effect, signal, untracked } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurns, formatTurns, parseTurn } from '../cube/state';
import { mergedText } from '../cross';
import { SLOTS, type Slot, pairSolved } from '../f2l';
import { ScrambleGuide } from '../scramble/guide';
import { type TimedTurn, turnTimes } from '../solve/clock';
import { type Coach, LOOK_PAIRS } from '../training';
import type { StripTurn } from '../ui';
import type { Highlight } from '../view3d';
import type { AskCoach } from './answers';
import type { Coached } from './coached';
import { open } from './coaches';
import type { CubeLink, CubeListener } from './link';
import { stripOf } from './solving';
import { CROSS_PIECES, pairPieces } from './walks';

/** Where looking ahead begins on a real solve: the cube, the pair to look for, and the turns that are made meanwhile, in cube names. */
export interface AheadStart { state: string; slot: Slot; first: readonly Turn[] }

/** From the last turn of one pair to the first of the next: what to get to, and what's good enough for a pair that took much longer. */
export const TARGET_MS = 1_000;
export const GOOD_MS = 1_500;
/** Whoever hasn't turned by then didn't see the next pair. */
const LOST_MS = 2_000;
/** Without a turn for this long in the middle of a pair, they get help with it. */
const STUCK_MS = 6_000;

/** All four pairs after a cross. With `start`, only the turns before one pair, and then that one. */
export const aheadCoach = (ask: AskCoach, start?: AheadStart): Partial<Coach> => ({
  goal: () => (state) => (start ? pairSolved(state, start.slot) : !open(state).length),
  setups: (_, state) => (start ? [] : ask('setups', LOOK_PAIRS, state)),
  start: () => start?.state ?? ask('start', LOOK_PAIRS),
});

/** What goes in now, and what to watch meanwhile. */
interface Eyes { due: Slot | null; watch: Slot | null }
const NOWHERE: Eyes = { due: null, watch: null };

/** Putting one pair in slowly while the eyes are on the next one, and how long it takes to go on with that. Give it to `useCube`. */
export class Ahead implements CubeListener {
  readonly hold = SOLVING_HOLD;
  readonly eyes = signal(NOWHERE);
  /** The times between the pairs, in milliseconds. */
  readonly gaps = signal<readonly number[]>([]);
  /** Where the pair is that they can't find. Empty as long as they don't look for long. */
  readonly missed = signal('');
  /** They don't get any further with a pair. */
  readonly stuck = signal(false);
  /** Pairs that are still out. One that's broken up for a moment to put the next one in isn't. */
  readonly out = signal<number>(SLOTS.length);
  /** Of the turns to begin with: those that are left. A wrong one is taken back first. */
  readonly left = signal<readonly StripTurn[]>([]);
  /** All of those turns, a half turn as one. */
  readonly first: readonly string[];
  /** What it's about, in colour. */
  readonly lit: ReadonlySignal<Highlight | null>;

  /** The cube when the last pair was in, and the turns since. */
  private from = '';
  private turns: Turn[] = [];
  /** The turn that ended the last pair, until they go on. */
  private closed: TimedTurn | null = null;
  private then: Eyes | null = null;
  private where = '';
  /** Follows the turns to begin with. Null when there are none. */
  private guide: ScrambleGuide | null = null;
  private plan: { state: string; eyes: Promise<Eyes> } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly coached: Coached, private readonly options: { ask: AskCoach; link: Pick<CubeLink, 'hold'>; start?: AheadStart }) {
    const { start } = options;
    this.first = mergedText(start?.first ?? []).split(' ').filter(Boolean);
    const { practice } = coached;
    /** The pairs that go in with those turns, or the cross. */
    const during = start && open(start.state).filter((slot) => !open(applyTurns(start.state, this.first.join(' '))).includes(slot));
    const meanwhile = during?.length && during.length < SLOTS.length ? during.flatMap(pairPieces) : start ? CROSS_PIECES : [];
    this.lit = computed(() => {
      const { due, watch } = this.eyes.value;
      const hint = this.stuck.value && coached.hint.value;
      if (hint) return hint.lit;
      const eyesOn = watch ?? due;
      if (!eyesOn) return coached.lit.value;
      return { pieces: pairPieces(eyesOn), ...(!this.missed.value && { quiet: watch && due ? pairPieces(due) : meanwhile }) };
    });
    effect(() => {
      const [phase, state] = [practice.phase.value, practice.start.value];
      untracked(() => {
        if (phase === 'ready' && state) void this.begin(state);
        if (phase !== 'setup' && phase !== 'done') return;
        clearTimeout(this.timer);
        // The old time and the new one stay until they've seen them.
        if (phase === 'done' && start) practice.stays.value = true;
        else this.eyes.value = NOWHERE;
        if (phase === 'setup' && state && !start) void this.look(state);
      });
    });
  }

  cubeState(state: string): void { this.coached.cubeState(state); }
  cubeTurn(move: CubeMove): void {
    const isRunning = ['ready', 'turning'].includes(this.coached.practice.phase.peek());
    if (isRunning) batch(() => this.follow(move));
    this.coached.cubeTurn(move);
  }
  cubeTilt(): void {}
  cubeGone(): void {
    clearTimeout(this.timer);
    this.coached.cubeGone();
  }

  private async begin(state: string): Promise<void> {
    const { start } = this.options;
    clearTimeout(this.timer);
    [this.from, this.turns, this.closed, this.then] = [state, [], null, null];
    this.guide = start ? new ScrambleGuide(this.first.join(' ')) : null;
    batch(() => {
      [this.gaps.value, this.missed.value, this.stuck.value, this.out.value] = [[], '', false, open(state).length];
      this.left.value = this.guide ? stripOf(this.guide, []) : [];
      this.eyes.value = { due: null, watch: start?.slot ?? null };
    });
    if (start) return;
    const eyes = await this.look(state);
    if (this.from === state) this.eyes.value = eyes;
  }

  /** The pair to begin with and the one after it. It's known by the time they've set it up. */
  private look(state: string): Promise<Eyes> {
    if (this.plan?.state !== state) {
      const eyes = this.options.ask('chooseNext', state, this.heldNow).then((choice) => ({ due: choice?.slot ?? null, watch: choice?.next?.slot ?? null }));
      this.plan = { state, eyes };
    }
    return this.plan!.eyes;
  }

  private follow(move: CubeMove): void {
    const turn = parseTurn(move.turn);
    const timed = { ...move, arrived: performance.now() };
    this.turns.push(turn);
    clearTimeout(this.timer);
    this.stuck.value = false;
    if (this.guide && !this.guide.done) {
      this.guide.follow(turn);
      this.left.value = stripOf(this.guide, this.left.peek());
      if (this.guide.done) this.pairIn(move.state, timed);
      return;
    }
    if (this.closed) {
      this.gaps.value = [...this.gaps.peek(), turnTimes([this.closed, timed])[1]];
      this.closed = null;
      this.missed.value = '';
      this.goOn();
    }
    const out = open(move.state).length;
    // Every slot counts as open while the cross isn't whole, so a pair that's in for a moment isn't one that went in.
    if (this.guide) return;
    if (out < this.out.peek()) {
      this.out.value = out;
      if (out) this.pairIn(move.state, timed);
    } else this.timer = setTimeout(() => { this.stuck.value = true; }, STUCK_MS);
  }

  /** From here the clock runs until the next turn. */
  private pairIn(state: string, last: TimedTurn): void {
    const [before, turns] = [this.from, formatTurns(this.turns)];
    [this.from, this.turns, this.closed, this.where] = [state, [], last, ''];
    let isLost = false;
    const tell = () => { if (isLost && this.closed === last) this.missed.value = this.where; };
    this.timer = setTimeout(() => { isLost = true; tell(); }, LOST_MS);
    void this.findNext(before, turns, state).then((where) => {
      if (this.from !== state) return;
      this.where = where;
      if (this.closed) tell();
      else this.goOn();
    }, console.error);
  }

  /** Where the pair they watched is now, and which one to watch while that goes in. */
  private async findNext(before: string, turns: string, state: string): Promise<string> {
    const { ask } = this.options;
    const hold = this.heldNow;
    const { watch } = this.eyes.peek();
    const seen = watch && (await ask('whereNext', before, { turns, hold }, watch) ?? await ask('whereNext', state, { turns: '', hold }, watch));
    // It may have gone in together with the last one.
    const choice = seen ? seen.choice : await ask('chooseNext', state, hold);
    if (this.from !== state) return '';
    const due = seen ? watch! : choice?.slot ?? null;
    this.then = { due, watch: this.guide ? null : (choice?.slot === due ? choice?.next?.slot : choice?.slot) ?? null };
    if (!seen) return '';
    const { first, corner, edge } = seen;
    return corner.where === edge.where ? `Both ${edge.where}.` : first === 'corner' ? `Corner ${corner.where}.` : `Edge ${edge.where}.`;
  }

  /** On to the pair they've been watching, once it's known what comes after it. */
  private goOn(): void {
    if (this.then) this.eyes.value = this.then;
    this.then = null;
  }

  private get heldNow() {
    const hold = this.options.link.hold.peek();
    return hold?.up === SOLVING_HOLD.up ? hold : SOLVING_HOLD;
  }
}
