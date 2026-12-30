import { computed, effect, signal } from '@preact/signals';
import { Averages, type Reviewed, Summaries, usualSteps, usualTime } from '../progress';
import { REVIEW_VERSION } from '../review';
import type { Store } from '../storage/store';
import type { AskCoach } from './answers';
import type { Library } from './library';
import { FIRST_PACE } from './steps';

/** Until there are enough solves to know the steps, the pace is a usual solve's, scaled to the few there are. */
const LATEST = 12;

/** Averages, the steps of every solve and what's usual, kept up to date with the solves. For everything in src/progress. */
export class Progress {
  /** Every solve that could be split into steps, oldest first. It stays as it was until a new solve has been worked out. */
  readonly reviewed = signal<readonly Reviewed[]>([]);
  /** False until that has been worked out for the first time. */
  readonly loaded = signal(false);
  /** How long each step usually takes. Null under five solves. */
  readonly usual = computed(() => usualSteps(this.reviewed.value));
  /** The same as one time for each of the seven steps, for the ring and the bar. Before `usual` is known it's a guess. */
  readonly pace = computed<readonly number[]>(() => {
    const usual = this.usual.value;
    if (usual) return [usual.cross, ...usual.pairs, usual.oll, usual.pll].map(({ middle }) => middle);
    const { solves } = this.averages;
    const times = solves.slice(-LATEST).flatMap(({ time, penalty }) => (penalty === 'DNF' ? [] : [time]));
    if (!times.length) return FIRST_PACE;
    const scale = sum(times) / times.length / sum(FIRST_PACE);
    return FIRST_PACE.map((time) => time * scale);
  });

  private readonly all = new Averages();
  private readonly updated = computed(() => {
    this.all.update(this.library.solves.value);
    return {};
  });
  private readonly summaries: Summaries;
  private opened: Promise<void> | null = null;
  /** Set while it's running, and whether solves changed since it began. */
  private running: { again: boolean } | null = null;

  constructor(private readonly library: Library, store: Pick<Store, 'setting' | 'set'>, ask: AskCoach) {
    this.summaries = new Summaries(store, (id) => library.recording(id), (solve, recording) => ask('summarise', solve, recording), REVIEW_VERSION);
    effect(() => { if (library.loaded.value && library.solves.value) void this.catchUp(); });
  }

  /** Read it like a signal: whoever does is told when the solves change. It's the same object each time. */
  get averages(): Averages {
    this.updated.value;
    return this.all;
  }

  /** Milliseconds a whole solve usually takes. Null under five solves, or if most were DNFs. */
  get usualTime(): number | null {
    const middle = usualTime(this.averages)?.middle ?? Infinity;
    return middle < Infinity ? middle : null;
  }

  /** Works out the steps of any solves that are new here. */
  private async catchUp(): Promise<void> {
    if (this.running) { this.running.again = true; return; }
    const running: { again: boolean } = this.running = { again: true };
    try {
      while (running.again) {
        running.again = false;
        const solves = this.library.solves.peek();
        const publish = () => { this.reviewed.value = this.summaries.reviewed(solves); };
        await (this.opened ??= this.summaries.load(solves));
        await this.summaries.catchUp(solves, () => { publish(); return !running.again; });
        if (!running.again) publish();
      }
      this.loaded.value = true;
    } catch (error) {
      console.error(error);
    } finally {
      this.running = null;
    }
  }
}

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
