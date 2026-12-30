import type { Turn } from '../cube/state';
import { type Track, handTurns, matchAlg, tidy, trackOf } from '../lastlayer';
import { type Facts, SLOTS, type Slot } from './facts';
import { groupMoves } from './moves';
import type { Span } from './split';
import { paceOf } from './timing';

/** Something went wrong that undid steps already done, so that they had to be done again. */
export interface Mistake {
  /** What they were doing. */
  during: 'pair' | 'oll' | 'pll';
  /** The turn that went wrong, as a place in the solve's turns. If that can't be told, the last one before they stopped. */
  slip: number;
  /** The algorithm they were doing, if it can be told. `turned` and `should` only if both are sure. */
  alg: Pick<Track, 'id' | 'turned' | 'should'> | null;
  redone: Redone;
}
/** Which steps had to be done again, or still have to be. */
export interface Redone { cross: boolean; pairs: Slot[]; oll: boolean }

/** A solve as it's split into steps: how the cube was before each turn, and at the end. */
export interface Turned {
  turns: readonly Turn[];
  times: readonly number[];
  states: readonly string[];
  facts: readonly Facts[];
}

/** Counted as hands count. No usual way to put a pair in takes the cross apart for more than 9, and no usual algorithm for the last layer has more than 21. */
const LONGEST = { pair: 9, pairWithoutStop: 14, algorithm: 22, twoAlgorithms: 30 };
/** Closing a slot is part of taking pairs out. More than this, and the cross was gone too. */
const CLOSING = 3;
/** Quarter turns: nothing that's one algorithm is as long. */
const FAR = 40;

/**
 * Tells what only looks like a mistake from what is one. Breaking up what's done is part of every pair and every
 * algorithm, so it's a mistake only if it was neither a known algorithm nor taken back, and the solver stopped to
 * look while it was broken. When in doubt it isn't one: then its time stays with the step, as it always has.
 */
export class Slips {
  /** Whether they stopped right before each turn. */
  private readonly stops: readonly boolean[];

  /** `theirs` are the algorithms they use for the last layer, for when more than one would have been right. */
  constructor(private readonly solve: Turned, private readonly theirs: readonly string[]) {
    const moves = groupMoves(solve.turns, solve.times);
    const { limit } = paceOf(moves, new Set());
    const stops = new Array<boolean>(solve.turns.length).fill(false);
    moves.forEach((move, i) => { stops[move.from] = i > 0 && move.start - moves[i - 1].end > limit; });
    this.stops = stops;
  }

  /** Where they stopped, partway from one state to another. */
  private stopsIn = (from: number, to: number): number[] => this.stops.flatMap((stop, i) => (stop && i > from && i < to ? [i] : []));
  stoppedIn = (from: number, to: number): boolean => this.stopsIn(from, to).length > 0;
  /** Whether nothing is left of these turns but turning the yellow side. */
  wasTakenBack = (from: number, to: number): boolean => tidy(this.between(from, to)).every(({ face }) => face === 'D');

  /** Whether the cross was apart for longer than any pair needs. */
  lostCross(from: number, to: number): boolean {
    const turns = handTurns(this.between(from, to));
    return turns > LONGEST.pairWithoutStop || (turns > LONGEST.pair && this.stoppedIn(from, to));
  }

  /**
   * The first mistake in the last layer from here on: from where that step began until everything that was done
   * then is whole again. `end` is where the step ends, or the last turn. Null if there was none.
   */
  inLastLayer(during: 'oll' | 'pll', from: number, end: number): (Span & { done: boolean; mistake: Mistake }) | null {
    const { facts } = this.solve;
    const isWhole = (i: number) => (during === 'oll' ? facts[i].twoLayers : facts[i].yellowDone);
    for (let at = from; at < end;) {
      if (isWhole(at + 1)) { at++; continue; }
      let to = at + 1;
      while (to <= end && !isWhole(to)) to++;
      if (to > end) return this.isLost(during, at, end) ? { from, to: end, done: false, mistake: this.mistake(during, at, end) } : null;
      const known = this.knownUntil(at, end, isWhole);
      if (known === null && !this.wasTakenBack(at, to) && this.wasLost(during, at, to)) return { from, to, done: true, mistake: this.mistake(during, at, to) };
      at = known ?? to;
    }
    return null;
  }

  private between = (from: number, to: number): readonly Turn[] => this.solve.turns.slice(from, to);

  /** Where the known algorithm that starts here ends. Some pass through whole layers on the way. */
  private knownUntil(from: number, end: number, isWhole: (i: number) => boolean): number | null {
    for (let to = from + 1; to <= Math.min(end, from + FAR); to++) if (isWhole(to) && matchAlg(this.between(from, to))) return to;
    return null;
  }

  /** Whether they were done with something else than an algorithm nobody told the app about. */
  private wasLost(during: 'oll' | 'pll', from: number, to: number): boolean {
    if (!this.stoppedIn(from, to)) return false;
    const { facts } = this.solve;
    const [before, after] = [facts[from], facts[to]];
    const turns = handTurns(this.between(from, to));
    // Putting pairs back hardly ever does OLL as well.
    if (during === 'oll') return !after.yellowDone || turns > LONGEST.algorithm;
    const isOff = () => (this.slipIn(from, to)?.at ?? null) !== null;
    if (after.yellowTurnsLeft !== null) return turns > LONGEST.twoAlgorithms || (this.lookedAtYellow(from, to) && isOff());
    if (!facts.some((now, i) => i > from && i < to && now.twoLayers)) return turns > LONGEST.algorithm;
    return turns > LONGEST.algorithm || !after.cornersDone || before.cornersDone || isOff();
  }

  /** The same while it's still broken: it has to be sure, because a step that's being done isn't a mistake. */
  private isLost(during: 'oll' | 'pll', from: number, end: number): boolean {
    if (!this.stoppedIn(from, end)) return false;
    const turns = handTurns(this.between(from, end));
    if (turns > LONGEST.algorithm) return true;
    const track = this.trackFrom(from, end);
    if (track ? track.at === null : during === 'oll') return false;
    const noticed = this.stops.findIndex((stop, i) => stop && i < end && (track ? i > track.at! : i > from && this.solve.facts[i].twoLayers));
    // They may still take it back.
    return noticed >= 0 && turns >= handTurns(this.between(from, noticed)) + CLOSING;
  }

  /** Whether they stopped with two layers whole: in the middle of PLL, there's nothing to see but that OLL has to be done again. */
  private lookedAtYellow = (from: number, to: number): boolean =>
    this.stopsIn(from, to).some((i) => this.solve.facts[i].twoLayers);
  private trackFrom = (from: number, to: number): Track | null => {
    const track = trackOf(this.solve.states[from], this.between(from, to), this.theirs);
    return track && { ...track, at: track.at === null ? null : from + track.at, right: track.right === null ? null : from + track.right };
  };

  /** Where they left the algorithm, as it was when they first stopped at it. What they do from there on may look like anything. */
  private slipIn(from: number, to: number): Track | null {
    let first: Track | null = null;
    let now: Track | null = null;
    for (const at of [...this.stopsIn(from, to), to]) {
      now = this.trackFrom(from, at);
      if (now) first = now.at === null ? null : first ?? now;
    }
    return first ?? now;
  }

  private mistake(during: 'oll' | 'pll', from: number, to: number): Mistake {
    const [stop = to] = this.stopsIn(from, to);
    const track = this.slipIn(from, to);
    // Whoever stopped right there had forgotten how it goes on.
    const isSlip = track !== null && track.at !== null && !this.stoppedIn(track.right! - 1, track.at + 1);
    const slip = isSlip ? track.at! : stop - 1;
    return {
      during, slip,
      alg: track && { id: track.id, turned: isSlip ? track.turned : null, should: isSlip ? track.should : null },
      redone: { ...this.brokenBy(slip, to), oll: during === 'pll' },
    };
  }

  /** What wasn't whole any more when they looked at it, up to where it was. */
  private brokenBy(slip: number, to: number): Pick<Redone, 'cross' | 'pairs'> {
    const { facts } = this.solve;
    const looks = this.stopsIn(slip, to);
    const [first] = looks;
    const wholeAgain = facts.findIndex((now, i) => i > (first ?? slip) && i <= to && now.cross);
    const cross = first !== undefined && !facts[first].cross && (wholeAgain < 0 || handTurns(this.between(first, wholeAgain)) > CLOSING);
    const seen = looks.filter((i) => facts[i].cross);
    if (!seen.length && wholeAgain >= 0) seen.push(wholeAgain);
    return { cross, pairs: SLOTS.filter((_, s) => seen.some((i) => !facts[i].pairs[s])) };
  }
}
