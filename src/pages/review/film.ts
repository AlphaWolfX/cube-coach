import { type Signal, batch, effect, signal } from '@preact/signals';
import type { Best, Lesson, Stand } from '../../app/lessons';
import type { CubePicture } from '../../app/picture';
import { CROSS_PIECES, type Walk, pairPieces, stateAfter, turnsIn } from '../../app/walks';
import type { AlgStep, Hold } from '../../cube/hold';
import { type Face, type Turn, invertTurn } from '../../cube/state';
import { type Replay, type Review, frameAt, makeReplay, moveStart, pairSlot, slipMoment } from '../../review';
import { QUICK, Spring, onFrame } from '../../ui';
import type { Highlight } from '../../view3d';

/** Under a finger a turn takes this long, or as long as there is, so that it can be held part of the way. */
const SCRUB_TURN_MS = 600;

/** The best way isn't a recording, so all its turns take as long as each other. */
const BEST_TURN_MS = 550;
/** How much of that a turn is moving. */
const MOVING = 0.62;

/** Part of a solve, from when to when, and the moment to open it at. */
interface Part { start: number; end: number; opens: number }

/** What an arrow can show: one side, turned on its own. */
const plainTurn = (step?: AlgStep): Turn | null => (step?.turns.length === 1 && /^[URFDLB]/.test(step.text) ? step.turns[0] : null);

/**
 * A solve on the cube, held as it was: played as fast as it was, or moved by a finger. A step on its own first
 * stands still at the moment that matters, with an arrow, until someone plays it. The best way can be shown in its place.
 */
export class Film {
  readonly playing = signal(false);
  /** Milliseconds along the bar. */
  readonly position = signal(0);
  /** The steps being looked at. Null is the whole solve. */
  readonly steps = signal<readonly number[] | null>(null);
  /** The best way is on the cube instead, after this many of its turns. Null while it's the solve. */
  readonly best = signal<number | null>(null);
  /** The pieces a step on its own is about. The others are black, as when it's practised, so it's clear which corner is meant. */
  private readonly lit = signal<Highlight | null>(null);
  /** Standing still, with something marked. */
  private readonly stand = signal<Stand | null>(null);
  private walk: Walk | null = null;
  private lessons: readonly Lesson[] = [];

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

  /** What there is to say about each step, and where to stand still for it. */
  teach(lessons: readonly Lesson[]): void { this.lessons = lessons; }

  /** From here on, only these steps are played, or everything. */
  choose(steps: readonly number[] | null): void {
    this.leave();
    this.steps.value = steps;
    this.chosen = this.review.steps.flatMap(({ start, end, mistake }, i): Part[] => {
      if (steps && !steps.includes(i)) return [];
      // The first moment of all is a little earlier, so that the first turn can be seen.
      const from = start || this.replay.start;
      // What matters may have been in the step before: a turn that went wrong, or a pair that could be seen already.
      const stand = steps?.length === 1 ? this.lessons[i]?.stand : undefined;
      const opens = stand ? this.momentAfter(stand.turns, i) : steps && mistake ? slipMoment(this.review, mistake) : from;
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

  /** Goes to a moment, or to where what's chosen begins. A step on its own stands still there, and says what it's about. */
  go(moment?: number): void {
    this.leave();
    this.to(moment ?? this.chosen[0].opens);
    const steps = this.steps.peek();
    if (moment === undefined && steps?.length === 1) this.stand.value = this.lessons[steps[0]]?.stand ?? null;
  }

  /** Just before one of their turns, with an arrow for it. */
  before(turns: number): void {
    const [index] = this.steps.peek()!;
    this.leave();
    this.to(this.momentAfter(turns, index));
    const { moves } = this.review;
    const move = moves.find(({ from }) => from >= turns)!;
    this.stand.value = { turns, hold: move.before, lit: this.lit.peek(), ...(move.turns.length === 1 && { next: move.turns[0] }) };
  }

  /** Just before a turn of the best way, with an arrow for it. */
  beforeBest({ walk }: Best, turns: number): void {
    this.leave();
    this.walk = walk;
    this.best.value = turns;
  }

  /** The moment after so many turns. Before a step's own first turn, that's where its waiting begins. */
  private momentAfter(turns: number, index: number): number {
    const step = this.review.steps[index];
    return turns === step.from ? step.start || this.replay.start : turns ? this.replay.to[turns - 1] : this.replay.start;
  }

  /** Nothing stands still any more, and it's the solve again. */
  private leave(): void {
    this.pause();
    batch(() => {
      this.stand.value = null;
      this.best.value = null;
    });
  }

  /** From here to the end of what's chosen, or from its beginning. The waiting is played too: it's what there is to learn from. */
  play(): void {
    if (this.best.peek() !== null) return this.playBest();
    this.leave();
    const partAt = (moment: number) => this.chosen.find(({ end }) => moment < end);
    if (!partAt(this.moment)) this.to(this.chosen[0].opens);
    this.playing.value = true;
    this.stop = onFrame((seconds) => {
      const part = partAt(this.moment);
      if (!part) return this.pause();
      this.to(Math.min(part.end, Math.max(part.start, this.after(seconds * 1_000))));
    });
  }

  /** The best way from here to its end, or from its beginning. */
  private playBest(): void {
    this.pause();
    const { length } = turnsIn(this.walk!);
    if (this.best.peek()! >= length) this.best.value = 0;
    this.playing.value = true;
    let waited = Infinity;
    this.stop = onFrame((seconds) => {
      waited += seconds * 1_000 * this.speed();
      if (waited < BEST_TURN_MS) return;
      if (this.best.peek()! >= length) return this.pause();
      waited = 0;
      this.best.value!++;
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
    this.leave();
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
    const best = this.best.peek();
    if (best !== null) {
      this.pause();
      this.best.value = Math.min(turnsIn(this.walk!).length, Math.max(0, best + by));
      return null;
    }
    const { moves } = this.review;
    const replay = this.underFinger;
    // A quick finger is ahead of what's to be seen.
    const now = this.settling.moving ? this.settling.target : this.moment;
    const { move } = frameAt(replay, now);
    const isBegun = move < moves.length && moveStart(replay, moves[move]) < now;
    const made = moves[by > 0 || isBegun ? move : move - 1];
    if (!made) return null;
    this.leave();
    const [start, end] = [moveStart(replay, made), replay.to[made.to - 1]];
    this.settling.set(by > 0 ? Math.max(now, start) : Math.min(now, end));
    this.settling.to(by > 0 ? end : start, { feel: QUICK });
    return this.review.steps.findIndex(({ from, to }) => from <= made.from && made.from < to);
  }

  /** Shows it on the cube until the returned function is called. */
  on(picture: CubePicture): () => void {
    let marked: unknown[] = [];
    let before = '';
    let moving: Face[] = [];
    let shown: number | null = null;
    return effect(() => {
      const { stand: { value: stand }, best: { value: best }, playing: { value: playing }, lit: { value: usual } } = this;
      const { replay, moment } = this.shown.value;
      if (best !== null) {
        if (best !== shown) this.showBest(picture, best, shown);
        before = '';
      } else {
        const { state, turning, orientation } = frameAt(replay, moment);
        const faces = turning.map(({ turn }) => turn.face);
        if (state !== before || moving.some((face) => !faces.includes(face))) picture.show(state);
        for (const { turn, progress } of turning) picture.setTurn(turn.face, turn.quarters === 3 ? -progress : progress);
        // Standing still, it's held straight, as its turns are written.
        if (stand) picture.setHold(stand.hold);
        else picture.hold(orientation);
        [before, moving] = [state, faces];
      }
      shown = best;

      // Which way it's best seen from depends on where everything is by now.
      const marks = [stand, best, playing, usual];
      if (marks.every((one, i) => one === marked[i]) && marked.length) return;
      marked = marks;
      const lit = stand ? stand.lit : usual;
      picture.highlight(lit);
      picture.next(stand ? stand.next ?? null : best !== null && !playing ? plainTurn(turnsIn(this.walk!)[best]) : null);
      // While it plays, it's seen the way they saw it.
      picture.lookAt(playing ? null : lit?.pieces?.filter((piece) => piece.length > 1) ?? null, playing ? undefined : lit?.colour);
    });
  }

  /** The best way after so many turns. One more or less than was `shown` is turned, not jumped to. */
  private showBest(picture: CubePicture, at: number, shown: number | null): void {
    const { start, hold } = this.walk!;
    const steps = turnsIn(this.walk!);
    const holdAt = (turns: number): Hold => steps[turns - 1]?.hold ?? hold;
    const ms = (BEST_TURN_MS * MOVING) / (this.playing.peek() ? this.speed() : 1);
    if (shown === at - 1) for (const turn of steps[shown].turns) picture.turn(turn, ms);
    else if (shown === at + 1) for (const turn of steps[at].turns) picture.turn(invertTurn(turn), ms);
    else picture.show(stateAfter(start, steps.slice(0, at)));
    picture.setHold(holdAt(at));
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
