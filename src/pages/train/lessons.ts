import { batch, signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { AskCoach } from '../../app/answers';
import { type Preferred, caseIn } from '../../app/coaches';
import { useApp } from '../../app/context';
import type { BorrowedPicture } from '../../app/picture';
import type { Training } from '../../app/training';
import { SOLVING_HOLD } from '../../cube/hold';
import { applyTurn } from '../../cube/state';
import { SLOTS, type Slot, caseOf as pairCaseOf, crossDone, pairSolved } from '../../f2l';
import { type Beat, type Choice, algorithms, beats, caseOf, moving, readyState, telling } from '../../lastlayer';
import { type ItemId, isLastLayer, kindOf, ownWay } from '../../training';
import type { Highlight } from '../../view3d';

/** One case, how to spot it and how it's solved. */
export interface Lesson {
  start: string;
  /** What people call it, if they call it anything. */
  name: string;
  look: string;
  beats: readonly Beat[];
  /** Why it works: a sentence for each chunk, or one for all of them. */
  why: readonly string[];
  /** What to light while looking for it, and while it's being solved. */
  spot: Highlight;
  lit: Highlight;
  /** What has to be in view while it's being solved, if that isn't clear. */
  goal: readonly string[] | null;
}

export function caseLesson(item: ItemId, preferred: Preferred): Lesson {
  const it = caseOf(caseIn(item));
  const [alg] = algorithms(it, preferred[item]);
  return {
    start: readyState(it), name: it.name === it.id && it.step === 'oll' ? '' : it.name, look: it.look, beats: beats(alg),
    why: it.idea && alg.text === it.algs[0].text ? [it.idea] : [],
    spot: it.step === 'oll' ? { colour: 'D' } : { pieces: telling(it) },
    // Not needed until it plays, and too slow for while the page slides in.
    get lit() { return { pieces: moving(alg) }; },
    goal: null,
  };
}

/** Every algorithm for a case that can be chosen, their own among them, and the one that's taught. */
export function choicesFor(training: Training, item: ItemId): { all: Choice[]; chosen: string } {
  const it = caseOf(caseIn(item));
  const preferred = training.preferred.value[item];
  const own = [preferred, ownWay(training.goesAt(item))].flatMap((text) => (text ? algorithms(it, text).slice(0, 1) : []));
  const all = [...algorithms(it), ...own];
  return { all: all.filter(({ key }, i) => all.findIndex((one) => one.key === key) === i), chosen: algorithms(it, preferred)[0].key };
}

/** Where the pair is that this item is about, on a cube that has it. */
const slotOf = (item: ItemId, state: string): Slot | undefined =>
  (crossDone(state) ? SLOTS.find((slot) => !pairSolved(state, slot) && `f2l:${pairCaseOf(state, slot)}` === item) : undefined);

const pairPieces = (slot: Slot) => [`U${slot}`, slot, ...slot];

/** What to keep in colour while something is practised that's only about a few pieces. */
export function onlyAbout(item: ItemId, state: string): Highlight | null {
  if (kindOf(item) === 'cross') return { pieces: ['U', 'F', 'R', 'B', 'L', 'UF', 'UR', 'UB', 'UL'] };
  const slot = kindOf(item) === 'f2l' && slotOf(item, state);
  return slot ? { pieces: pairPieces(slot) } : null;
}

async function pairLesson(ask: AskCoach, item: ItemId): Promise<Lesson | null> {
  const start = await ask('start', item);
  const slot = slotOf(item, start);
  const [way] = slot ? await ask('waysToSolve', start, slot, SOLVING_HOLD) : [];
  if (!way) return null;
  const { rotation, steps } = way;
  const pieces = pairPieces(way.slot);
  return {
    start, name: '', look: '', spot: { pieces }, lit: { pieces }, goal: [...way.slot],
    beats: beats({ chunks: [...(rotation ? [rotation.text] : []), ...steps.map(({ held }) => held)].map((text) => ({ text, name: null })) }),
    why: [...(rotation ? [rotation.say] : []), ...steps.map(({ say }) => say)],
  };
}

/** Null until it's ready, which for a last-layer case is at once. */
export function useLesson(item: ItemId | undefined): Lesson | null {
  const { ask, training } = useApp();
  const preferred = training.value?.preferred.value ?? {};
  const [lesson, setLesson] = useState(() => (item && isLastLayer(item) ? caseLesson(item, preferred) : null));
  useEffect(() => {
    if (!item) return;
    if (isLastLayer(item)) return setLesson(caseLesson(item, preferred));
    let gone = false;
    pairLesson(ask, item).then((made) => { if (!gone) setLesson(made); }, console.error);
    return () => { gone = true; };
  }, [item, item && preferred[item]]);
  return lesson;
}

const BEAT_MS = 520;
const HALF_TURN_MS = 680;
/** How much of its time a turn is moving. The rest is for seeing what it did. */
const MOVING = 0.62;
/** Between two chunks, so they're seen as chunks. */
const BREATH_MS = 340;
/** For the lights to change and the eye to find them. */
const BEGIN_MS = 450;
/** The solved cube stays this long before it's the case again. */
const END_MS = 1_800;

/** Plays a lesson on a cube of its own: all of it, or one chunk. */
export class LessonPlayer {
  /** The beat that's being played or comes next. Null while it only shows the case. */
  readonly at = signal<number | null>(null);
  readonly playing = signal(false);
  /** How many beats the cube on screen has made. */
  private made = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly picture: BorrowedPicture, private readonly lesson: Lesson) {
    picture.setHold(SOLVING_HOLD);
    this.rest();
  }

  /** Plays on from where it is, or stops there. */
  toggle(): void {
    const { made, lesson: { beats: { length } } } = this;
    if (this.playing.peek()) this.stop();
    else this.play(made < length ? made : 0, length);
  }

  chunk(index: number): void {
    const { beats: all } = this.lesson;
    this.play(all.findIndex(({ chunk }) => chunk === index), all.findLastIndex(({ chunk }) => chunk === index) + 1);
  }

  stop(): void {
    clearTimeout(this.timer);
    batch(() => {
      this.playing.value = false;
      if (this.at.peek() !== null) this.at.value = this.made;
    });
  }

  /** Back to the case as it's met. */
  private rest(): void {
    const { picture, lesson: { start, spot } } = this;
    this.at.value = null;
    this.made = 0;
    picture.show(start);
    picture.setHold(SOLVING_HOLD);
    picture.highlight(spot);
    picture.lookAt(spot.pieces ?? LAST_LAYER, spot.colour);
  }

  private play(from: number, to: number): void {
    const { picture, lesson: { start, beats: all, lit, goal } } = this;
    this.stop();
    if (from !== this.made) {
      this.made = from;
      picture.show(all.slice(0, from).flatMap(({ turns }) => turns).reduce(applyTurn, start));
      picture.setHold(all[from].from);
    }
    picture.highlight(lit);
    picture.lookAt(goal);
    batch(() => { this.at.value = from; this.playing.value = true; });
    this.timer = setTimeout(() => this.beat(to), BEGIN_MS);
  }

  private beat(to: number): void {
    const { picture, lesson: { beats: all } } = this;
    const { text, turns, from, to: held, chunk } = all[this.made++];
    const ms = text.endsWith('2') ? HALF_TURN_MS : BEAT_MS;
    for (const turn of turns) picture.turn(turn, ms * MOVING);
    if (from !== held) picture.setHold(held);
    this.timer = setTimeout(() => {
      const { made } = this;
      if (made < to) {
        this.at.value = made;
        this.timer = setTimeout(() => this.beat(to), all[made].chunk === chunk ? 0 : BREATH_MS);
        return;
      }
      this.stop();
      if (made === all.length) this.timer = setTimeout(() => this.rest(), END_MS);
    }, ms);
  }
}

const LAST_LAYER = ['DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'];
