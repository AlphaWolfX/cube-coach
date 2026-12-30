import { type Signal, signal } from '@preact/signals';
import { CUE_SETTINGS, type CueSettings, readCueSettings } from '../cues';
import type { Store } from '../storage/store';
import { SESSION_MINUTES } from '../training';

const KIND = 'setting';
/** One note each, so that they're in every backup and export, and the latest choice wins. */
interface Choice { key: string; value: unknown }
interface Known { signal: Signal<unknown>; /** What's stored, or about to be. */ kept: unknown; check: (saved: unknown) => unknown }

/** How much the coach does: leads through every step, says what comes next just before it's time, or only helps after standing still for a while. */
export type Coaching = 'every' | 'next' | 'stuck';
/** Whether it does so without being asked. */
export interface Helper { on: boolean; when: Coaching }
const readCoaching = (saved: unknown): Coaching => (saved === 'next' || saved === 'stuck' ? saved : 'every');

/** Everything someone can choose. Setting a signal's value saves it. */
export class Settings {
  private readonly known = new Map<string, Known>();
  private notes: Promise<ReadonlyMap<string, unknown>>;
  private readonly loading: Promise<void>[] = [];

  /** The 15-second countdown before a solve. */
  readonly inspection: Signal<boolean>;
  /** How long today's training takes. */
  readonly minutes: Signal<number>;
  /** In a solve with the coach. Whether it's there is chosen on the solve page, every time anew. */
  readonly coaching: Signal<Coaching>;
  /** Sound, touch, voice and control by the cube. Change it inside the tap: that's what allows sound to start. */
  readonly cues: Signal<Readonly<CueSettings>>;

  constructor(private readonly store: Store) {
    this.notes = this.read();
    this.inspection = this.of('inspection', false);
    this.minutes = this.of('sessionMinutes', SESSION_MINUTES);
    this.coaching = this.of<Coaching>('coaching', 'every', readCoaching);
    this.cues = this.of<Readonly<CueSettings>>('cues', CUE_SETTINGS, readCueSettings);
  }

  /**
   * The saved value of anything, or `usual` until it's loaded or set. Asking again gives
   * the same signal. `check` can repair a value saved by an older version.
   */
  of<T>(key: string, usual: T, check: (saved: unknown) => T = (saved) => saved as T): Signal<T> {
    const before = this.known.get(key)?.signal as Signal<T> | undefined;
    if (before) return before;
    const value = signal(usual);
    const known: Known = { signal: value as Signal<unknown>, kept: usual, check };
    this.known.set(key, known);
    const save = (next: unknown) => { this.store.saveNote<Choice>(KIND, { key, value: next }, `${KIND}-${key}`).catch(console.error); };
    value.subscribe((next) => {
      if (next === known.kept) return;
      known.kept = next;
      save(next);
    });
    this.loading.push(this.notes.then(async (notes) => {
      // Older versions kept it apart, where no backup found it.
      const old = notes.has(key) ? undefined : await this.store.setting(key);
      const saved = notes.get(key) ?? old;
      // Something chosen before this arrived is newer.
      if (saved === undefined || known.kept !== usual) return;
      value.value = (known.kept = check(saved)) as T;
      if (old !== undefined) save(known.kept);
    }).catch(console.error));
    return value;
  }

  /** A backup or a file may have brought other choices. */
  async reload(): Promise<void> {
    const before = new Map([...this.known.values()].map((known) => [known, known.kept]));
    const notes = await this.read();
    this.notes = Promise.resolve(notes);
    for (const [key, known] of this.known) {
      // Something chosen in the meantime is newer.
      if (!notes.has(key) || !before.has(known) || before.get(known) !== known.kept) continue;
      const next = known.check(notes.get(key));
      if (JSON.stringify(next) !== JSON.stringify(known.kept)) known.signal.value = known.kept = next;
    }
  }

  private async read(): Promise<ReadonlyMap<string, unknown>> {
    const notes = await this.store.notes<Choice>(KIND);
    return new Map(notes.map(({ data }) => [data?.key, data?.value]));
  }

  /** Resolves when everything asked for so far has its saved value. */
  async loaded(): Promise<void> { await Promise.all(this.loading); }
}
