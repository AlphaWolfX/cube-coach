import { type Signal, batch, signal } from '@preact/signals';
import type { CubePicture } from '../../app/picture';
import { CROSS_PIECES, pairPieces } from '../../app/walks';
import type { Face } from '../../cube/state';
import { type Replay, type Review, frameAt, makeReplay, moveStart, pairSlot, slipMoment } from '../../review';
import { QUICK, Spring, onFrame } from '../../ui';
import type { Highlight } from '../../view3d';

/** Under a finger a turn takes this long, or as long as there is, so that it can be held part of the way. */
const SCRUB_TURN_MS = 600;

/** Part of a solve, from when to when, and the moment to open it at. */
interface Part { start: number; end: number; opens: number }

/** A solve on the cube, held as it was: played as fast as it was, or moved by a finger. */
export class Film {
  readonly playing = signal(false);
  /** Milliseconds along the bar. */
  readonly position = signal(0);
  /** The steps being looked at. Null is the whole solve. */
  readonly steps = signal<readonly number[] | null>(null);
  /** The pieces a step on its own is about. The others are black, as when it's practised, so it's clear which corner is meant. */
  private readonly lit = signal<Highlight | null>(null);

  private readonly replay: Replay;
  private readonly underFinger: Replay;
  /** Milliseconds after the first turn, and which of the two shows it. */
  private readonly shown: Signal<{ moment: number; replay: Replay }>;
  private readonly settling: Spring;
  private stop = () => {};
  /** What's played. */
  private chosen: readonly Part[] = [];

  /** `speed` is asked all the time while it plays. */
  constructor(private readonly review: Review, private readonly speed: () => number = () => 1) {
    this.replay = makeReplay(review);
    this.underFinger = makeReplay(review, SCRUB_TURN_MS);
    this.shown = signal({ moment: this.replay.start, replay: this.replay });
    this.settling = new Spring(0, (moment) => this.to(moment, this.underFinger));
  }

  /** From here on, only these steps are played, or everything. */
  choose(steps: readonly number[] | null): void {
    this.steps.value = steps;
    this.chosen = this.review.steps.flatMap(({ start, end, mistake }, i): Part[] => {
      if (steps && !steps.includes(i)) return [];
      // The first moment of all is a little earlier, so that the first turn can be seen.
      const from = start || this.replay.start;
      // The turn that went wrong may have been one of the step before.
      const opens = steps && mistake ? slipMoment(this.review, mistake) : from;
      return [{ start: Math.min(from, opens), end, opens }];
    });
    this.lit.value = steps?.length === 1 ? this.piecesOf(steps[0]) : null;
  }

  /** A finger or a turn has moved on to this step. The whole solve stays the whole solve. Says whether that's another one than before. */
  reach(step: number): boolean {
    const steps = this.steps.peek();
    if (!steps || steps.includes(step)) return false;
    this.choose([step]);
    return true;
  }

  /** Goes to a moment, or to where what's chosen begins. */
  go(moment = this.chosen[0].opens): void {
    this.pause();
    this.to(moment);
  }

  /** From here to the end of what's chosen, or from its beginning. The waiting is played too: it's what there is to learn from. */
  play(): void {
    this.pause();
    const partAt = (moment: number) => this.chosen.find(({ end }) => moment < end);
    if (!partAt(this.moment)) this.go();
    this.playing.value = true;
    this.stop = onFrame((seconds) => {
      const part = partAt(this.moment);
      if (!part) return this.pause();
      this.to(Math.min(part.end, Math.max(part.start, this.after(seconds * 1_000))));
    });
  }

  /** The moment to show this many milliseconds from now. Slower is for seeing the turns: waiting for the next one needn't take longer than it did. */
  private after(ms: number): number {
    const { moment, replay } = this;
    const speed = this.speed();
    const { turning, done } = frameAt(replay, moment);
    if (turning.length) return moment + ms * speed;
    const pace = Math.max(1, speed);
    // A turn is slow from its very beginning, or its layer would jump before it creeps.
    const wait = ((replay.from[done] ?? Infinity) - moment) / pace;
    return ms <= wait ? moment + ms * pace : replay.from[done] + (ms - wait) * speed;
  }

  pause(): void {
    this.stop();
    this.settling.stop();
    this.playing.value = false;
  }

  /** Follows a finger along the bar. */
  scrub(place: number): void {
    this.pause();
    this.to(place, this.underFinger);
  }

  /** The finger is gone, so a layer that was part of the way falls into place. */
  letGo(): void {
    const { moment } = this;
    const { turning, done } = frameAt(this.underFinger, moment);
    if (!turning.length) return;
    const { from, to } = this.underFinger;
    this.settling.set(moment);
    this.settling.to(turning[0].progress < 0.5 ? from[done] : to[done], { feel: QUICK });
  }

  /** Makes the next turn, or takes the last one back, without the waiting. Returns the step it belongs to, or null if there is none. */
  step(by: 1 | -1): number | null {
    const { moves } = this.review;
    const replay = this.underFinger;
    // A quick finger is ahead of what's to be seen.
    const now = this.settling.moving ? this.settling.target : this.moment;
    const { move } = frameAt(replay, now);
    const isBegun = move < moves.length && moveStart(replay, moves[move]) < now;
    const made = moves[by > 0 || isBegun ? move : move - 1];
    if (!made) return null;
    this.pause();
    const [start, end] = [moveStart(replay, made), replay.to[made.to - 1]];
    this.settling.set(by > 0 ? Math.max(now, start) : Math.min(now, end));
    this.settling.to(by > 0 ? end : start, { feel: QUICK });
    return this.review.steps.findIndex(({ from, to }) => from <= made.from && made.from < to);
  }

  /** Shows it on the cube until the returned function is called. */
  on(picture: CubePicture): () => void {
    const stopLights = this.lit.subscribe((lit) => picture.highlight(lit));
    let before = '';
    let moving: Face[] = [];
    const stopTurns = this.shown.subscribe(({ replay, moment }) => {
      const { state, turning, orientation } = frameAt(replay, moment);
      const faces = turning.map(({ turn }) => turn.face);
      if (state !== before || moving.some((face) => !faces.includes(face))) picture.show(state);
      for (const { turn, progress } of turning) picture.setTurn(turn.face, turn.quarters === 3 ? -progress : progress);
      picture.hold(orientation);
      before = state;
      moving = faces;
    });
    return () => { stopTurns(); stopLights(); };
  }

  /** None for the last layer: there it's about all of them. */
  private piecesOf(index: number): Highlight | null {
    const { kind, slot } = this.review.steps[index];
    const pieces = kind === 'cross' ? CROSS_PIECES : kind === 'pair' && slot ? pairPieces(pairSlot(slot)) : null;
    return pieces && { pieces };
  }

  private get moment(): number { return this.shown.peek().moment; }

  private to(moment: number, replay = this.replay): void {
    batch(() => {
      this.shown.value = { moment, replay };
      this.position.value = Math.min(this.review.time, Math.max(0, moment));
    });
  }
}
