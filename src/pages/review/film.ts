import { type Signal, batch, signal } from '@preact/signals';
import type { CubePicture } from '../../app/picture';
import { type Part, momentAt, partsOf, placeAt } from '../../app/steps';
import type { Face } from '../../cube/state';
import { type Replay, type Review, frameAt, makeReplay } from '../../review';
import { QUICK, Spring, onFrame } from '../../ui';

/** Under a finger a turn takes this long, or as long as there is, so that it can be held part of the way. */
const SCRUB_TURN_MS = 600;

/** A solve on the cube, held as it was: played as fast as it was, or moved by a finger. */
export class Film {
  readonly playing = signal(false);
  /** Milliseconds along the bar, which has every go at a pair in one place. */
  readonly position = signal(0);

  private readonly parts: readonly Part[];
  private readonly replay: Replay;
  private readonly underFinger: Replay;
  /** Milliseconds after the first turn, and which of the two shows it. */
  private readonly shown: Signal<{ moment: number; replay: Replay }>;
  private readonly settling: Spring;
  private stop = () => {};
  /** What's played, in the order it was done. */
  private chosen: readonly Part[] = [];

  constructor(review: Review) {
    this.parts = partsOf(review);
    this.replay = makeReplay(review);
    this.underFinger = makeReplay(review, SCRUB_TURN_MS);
    this.shown = signal({ moment: this.replay.start, replay: this.replay });
    this.settling = new Spring(0, (moment) => this.to(moment, placeAt(this.parts, moment), this.underFinger));
  }

  /** From here on, only these steps are played, or everything. */
  choose(steps: readonly number[] | null): void {
    this.pause();
    this.chosen = this.parts.filter(({ step }) => !steps || steps.includes(step)).toSorted((a, b) => a.start - b.start);
  }

  /** Goes to a moment, or to where what's chosen begins. */
  go(moment = this.startOf(this.chosen[0])): void {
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
      const moment = Math.min(part.end, Math.max(this.startOf(part), this.moment + seconds * 1_000));
      this.to(moment, part.place + Math.max(0, moment - part.start));
    });
  }

  pause(): void {
    this.stop();
    this.settling.stop();
    this.playing.value = false;
  }

  /** Follows a finger along the bar. */
  scrub(place: number): void {
    this.pause();
    this.to(momentAt(this.parts, place), place, this.underFinger);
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

  /** Shows it on the cube until the returned function is called. */
  on(picture: CubePicture): () => void {
    let before = '';
    let moving: Face[] = [];
    return this.shown.subscribe(({ replay, moment }) => {
      const { state, turning, orientation } = frameAt(replay, moment);
      const faces = turning.map(({ turn }) => turn.face);
      if (state !== before || moving.some((face) => !faces.includes(face))) picture.show(state);
      for (const { turn, progress } of turning) picture.setTurn(turn.face, turn.quarters === 3 ? -progress : progress);
      picture.hold(orientation);
      before = state;
      moving = faces;
    });
  }

  private get moment(): number { return this.shown.peek().moment; }

  /** A little earlier for the first turn of all, so that it can be seen. */
  private startOf({ start }: Part): number { return start || this.replay.start; }

  private to(moment: number, place = placeAt(this.parts, moment), replay = this.replay): void {
    batch(() => {
      this.shown.value = { moment, replay };
      this.position.value = place;
    });
  }
}
