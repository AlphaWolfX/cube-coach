import { type ReadonlySignal, batch, computed, effect, signal, untracked } from '@preact/signals';
import type { CubeMove } from '../bluetooth/session';
import { SOLVING_HOLD } from '../cube/hold';
import { type Turn, applyTurns, formatTurns, parseTurn } from '../cube/state';
import { mergedText } from '../cross';
import { SLOTS, type Slot, pairSolved } from '../f2l';
import { ScrambleGuide } from '../scramble/guide';
import { type TimedTurn, turnTimes } from '../solve/clock';
import { type Coach, LOOK_PAIRS, type PairStop, pairStops } from '../training';
import type { SolveSteps, StripTurn } from '../ui';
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

/**
 * All four pairs at a pace, as far as it has got. Times are milliseconds from the first turn.
 * The aim is to keep turning: `stops` are the times nothing was turned for long, by that pace.
 */
export interface Round {
  /** Beats a minute. */
  bpm: number;
  /** How many pairs there are to put in. */
  of: number;
  /** Those that are in, in that order, and when the last turn of each was made. */
  pairs: readonly { slot: Slot; at: number }[];
  stops: readonly PairStop[];
  /** When the first turn was made, by the page's clock. Null before it. */
  began: number | null;
}

/** The stop that cost the most. */
export const longestStop = ({ stops }: Round): PairStop | undefined => stops.toSorted((a, b) => b.ms - a.ms)[0];

/** A pair usually takes about this many turns. */
const PAIR_TURNS = 8;

/**
 * A round for the ring: each pair as long as it took, and pale for as long as they had stopped.
 * Before the first turn, and without a round, it's four equal parts.
 */
export function roundSteps(round: Round | null, isRunning: boolean): SolveSteps {
  const { bpm = 60, of = SLOTS.length, pairs = [], stops = [], began = null } = round ?? {};
  const usual = (PAIR_TURNS * 60_000) / bpm;
  const isOver = pairs.length === of;
  return {
    status: began === null || (!isRunning && !isOver) ? 'ready' : isOver ? 'done' : 'solving',
    steps: Array.from({ length: of }, (_, i) => {
      const time = pairs[i] ? pairs[i].at - (pairs[i - 1]?.at ?? 0) : null;
      const stopped = stops.reduce((sum, { pair, ms }) => sum + (pair === i ? ms : 0), 0);
      return { kind: 'pair' as const, usual, time, thinking: Math.min(stopped, time ?? stopped) };
    }),
    elapsed: () => (began === null ? 0 : performance.now() - began),
  };
}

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
  /** The round that's being turned, or the last one. Null where there's no pace: with `start`. */
  readonly round = signal<Round | null>(null);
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
  /** The cube the round began with, every turn of it, and which of them began a pair after the first one. */
  private began = '';
  private made: (TimedTurn & { made: Turn })[] = [];
  private firsts: number[] = [];
  /** Pairs that went in since the last turn that began one. */
  private fresh = 0;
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
        // A round that was given up has nothing to show.
        const round = this.round.peek();
        if (phase === 'setup' && round && round.pairs.length < round.of) this.round.value = null;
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
    [this.began, this.made, this.firsts, this.fresh] = [state, [], [], 0];
    this.guide = start ? new ScrambleGuide(this.first.join(' ')) : null;
    const bpm = this.coached.practice.task.peek()?.bpm;
    batch(() => {
      this.round.value = bpm ? { bpm, of: open(state).length, pairs: [], stops: [], began: null } : null;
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
    this.keep(turn, timed, out < this.out.peek() ? move.state : null);
    if (out < this.out.peek()) {
      this.out.value = out;
      if (out) this.pairIn(move.state, timed);
    } else this.timer = setTimeout(() => { this.stuck.value = true; }, STUCK_MS);
  }

  /** One more turn of the round. With `state`, it put a pair in, and that's the cube now. */
  private keep(turn: Turn, timed: TimedTurn, state: string | null): void {
    const round = this.round.peek();
    if (!round) return;
    for (; this.fresh; this.fresh--) this.firsts.push(this.made.length);
    this.made.push({ ...timed, made: turn });
    const times = turnTimes(this.made);
    const went = state ? SLOTS.filter((slot) => !open(state).includes(slot) && open(this.began).includes(slot) && !round.pairs.some((pair) => pair.slot === slot)) : [];
    this.fresh = went.length;
    this.round.value = {
      ...round,
      began: round.began ?? timed.arrived,
      pairs: [...round.pairs, ...went.map((slot) => ({ slot, at: times.at(-1)! }))],
      stops: pairStops(this.made.map(({ made }) => made), times, round.bpm, this.firsts),
    };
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
