import 'fake-indexeddb/auto';
import { signal } from '@preact/signals';
import { vi } from 'vitest';
import { Library } from '../src/app/library';
import type { Coached } from '../src/app/coached';
import type { Practice } from '../src/app/practice';
import { Progress } from '../src/app/progress';
import { Settings } from '../src/app/settings';
import { Training } from '../src/app/training';
import { type Hold, SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurn, parseTurns } from '../src/cube/state';
import { CUE_SETTINGS, Cues } from '../src/cues';
import { perform, randomScramble, seeded, solution } from '../src/review/synthetic';
import { pathBetween } from '../src/scramble/generate';
import { Store } from '../src/storage/store';
import { ask } from './ask';

/** They hold it the way they're asked to. */
export const HELD = { hold: signal<Hold | null>(SOLVING_HOLD), asked: signal(SOLVING_HOLD) };

/** This many solves, an hour apart, with the last layer in two looks. */
export async function addSolves(store: Store, solves: number): Promise<void> {
  const random = seeded(7);
  for (let i = 0; i < solves; i++) {
    const start = applyTurns(SOLVED, randomScramble(random));
    const { solve, recording } = perform(start, solution(start, random, { twoLookPll: true }), random);
    await store.add({ ...solve, id: `solve-${i}`, at: new Date(Date.now() - (solves - i) * 3_600_000).toISOString() }, { ...recording, id: `solve-${i}` });
  }
}

/** Tests that move the clock by hand would otherwise run the storage out of patience: it answers in real time. */
export const PATIENT = { open: 1e9, read: 1e9, write: 1e9 };

let stores = 0;
/** An app's training, with this many solves behind it. */
export async function setUp(solves = 0, name = `practice-test-${++stores}`) {
  const store = new Store(name, ['github'], PATIENT);
  await addSolves(store, solves);
  const library = new Library(store, () => {});
  const settings = new Settings(store);
  const progress = new Progress(library, store, ask);
  await library.reload();
  await vi.waitFor(() => { if (!progress.loaded.value) throw new Error('Not yet'); });
  const saved = vi.fn();
  const cues = new Cues();
  const training = await Training.open({ ask, path: async (from, to) => pathBetween(from, to), link: HELD, settings, progress, notes: store, cues, saved });
  await vi.advanceTimersByTimeAsync(10);
  return { store, name, library, progress, training, saved, cues };
}

/** A cube in someone's hands. */
export class Hands {
  state = SOLVED;
  private readonly practice: Practice;
  constructor(private readonly listener: Coached) {
    this.practice = listener.practice;
    listener.cubeState(this.state);
  }
  async turn(turns: string, gap = 200): Promise<void> {
    for (const turn of parseTurns(turns)) {
      await vi.advanceTimersByTimeAsync(gap);
      this.state = applyTurn(this.state, turn);
      const now = performance.now();
      this.listener.cubeTurn({ turn: formatTurn(turn), state: this.state, localTime: now, cubeTime: now } as never);
      await vi.advanceTimersByTimeAsync(1);
    }
  }
  /** Follows the turns on screen to the next start. */
  async setUp(): Promise<void> {
    while (['preparing', 'done'].includes(this.practice.phase.value)) await vi.advanceTimersByTimeAsync(100);
    while (this.practice.phase.value === 'setup') await this.turn(this.practice.setup.value[0].text);
  }
  async followHints(): Promise<void> { while (this.practice.hint.value.length) await this.turn(this.practice.hint.value[0].text); }
}
