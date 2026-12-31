import { batch, computed, effect, signal } from '@preact/signals';
import { Averages, type Reviewed, Summaries, TREND_DAYS, level, usualSteps, usualTime } from '../progress';
import { REVIEW_VERSION } from '../review';
import type { Store } from '../storage/store';
import type { AskCoach } from './answers';
import { Goal } from './goal';
import type { Health } from './health';
import type { Library } from './library';
import type { Overview } from './overview';
import { FIRST_PACE } from './steps';

/** Until there are enough solves to know the steps, the pace is a usual solve's, scaled to the few there are. */
const LATEST = 12;
/** Where time goes is judged by about this many. */
const ENOUGH = 25;
const DAY_MS = 86_400_000;
/** While solves are worked out anew, what's shown follows this often. */
const EACH_MS = 250;

/** Averages, the steps of every solve and what's usual, kept up to date with the solves. For everything in src/progress. */
export class Progress {
  /** Every solve that could be split into steps, oldest first. It stays as it was until a new solve has been worked out. */
  readonly reviewed = signal<readonly Reviewed[]>([]);
  /** False until that has been worked out for the first time. */
  readonly loaded = signal(false);
  /** The latest solves are worked out, so it's known where time goes now. Older ones may still be to come. */
  readonly ready = signal(false);
  /** Nothing is being worked out: `reviewed` holds every solve there is. For what mustn't be decided on half of them. */
  readonly settled = signal(false);
  /** What was kept from before has been read, or can't be: from here on, `reviewed` has it. */
  readonly opened = signal(false);
  /** Why the steps couldn't be worked out, the last time it was tried. What was known before is still there. */
  readonly problem = signal('');
  /** How long each step usually takes. Null under five solves. */
  readonly usual = computed(() => usualSteps(this.reviewed.value));
  /** The same as one time for each of the seven steps, for the ring. Before `usual` is known it's a guess. */
  readonly pace = computed<readonly number[]>(() => {
    const usual = this.usual.value;
    if (usual) return [usual.cross, ...usual.pairs, usual.oll, usual.pll].map(({ middle }) => middle);
    const { solves } = this.averages;
    const times = solves.slice(-LATEST).flatMap(({ time, penalty }) => (penalty === 'DNF' ? [] : [time]));
    if (!times.length) return FIRST_PACE;
    const scale = sum(times) / times.length / sum(FIRST_PACE);
    return FIRST_PACE.map((time) => time * scale);
  });

  readonly goal: Goal;
  /** The chart, what changed and how the goal is coming along, as of the last `lookBack`. */
  readonly overview = signal<Overview | null>(null);

  private readonly all = new Averages();
  private readonly updated = computed(() => {
    this.all.update(this.library.solves.value);
    return {};
  });
  private readonly summaries: Summaries;
  private reading: Promise<void> | null = null;
  /** Set while it's running, and whether solves changed since it began. */
  private running: { again: boolean } | null = null;
  /** What `overview` was asked about, and how many solves its chart was to show. */
  private lookedAt: readonly unknown[] = [];
  private last = Infinity;

  constructor(
    private readonly library: Library, store: Pick<Store, 'setting' | 'set' | 'notes' | 'saveNote'>, private readonly ask: AskCoach,
    private readonly health?: Pick<Health, 'reviewFailed' | 'note'>,
  ) {
    this.goal = new Goal(computed(() => level(this.averages) ?? this.usualTime ?? sum(FIRST_PACE)), store);
    this.summaries = new Summaries(store, (id) => library.recording(id), (solve, recording) => ask('summarise', solve, recording), REVIEW_VERSION,
      (_, error) => health?.reviewFailed(error));
    effect(() => { if (library.loaded.value && library.solves.value) void this.catchUp(); });
    // A backup may have brought another goal.
    effect(() => { if (library.reloads.value) this.goal.load().catch(console.error); });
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

  /** Brings `overview` up to date, with a chart of the latest `last` solves, or of as many as before. What was there stays until then. */
  async lookBack(last = this.last): Promise<void> {
    this.last = last;
    const { averages, reviewed: { value: reviewed }, goal: { time: { value: goal } } } = this;
    const now = new Date();
    const about = [averages.solves, reviewed, goal, last, now.toDateString()];
    if (about.every((part, i) => part === this.lookedAt[i])) return;
    this.lookedAt = about;
    const from = new Date(now.getTime() - TREND_DAYS * DAY_MS).toISOString();
    const overview = await this.ask('overview', {
      solves: averages.solves, reviewed: reviewed.filter(({ solve }) => solve.at >= from), average: level(averages) ?? goal, goal, last, now,
    });
    if (this.lookedAt === about) this.overview.value = overview;
  }

  /** Tries again what couldn't be worked out. */
  retry(): void {
    this.summaries.retry();
    void this.catchUp();
  }

  /** Call it when the app comes back: what failed then may work now. */
  wake(): void { if (this.problem.peek() && !this.running) this.retry(); }

  /** Works out the steps of any solves that are new here. What was worked out before, by whichever version, is shown from the start and replaced as it goes. */
  private async catchUp(): Promise<void> {
    if (this.running) { this.running.again = true; return; }
    const running: { again: boolean } = this.running = { again: true };
    this.settled.value = false;
    try {
      while (running.again) {
        running.again = false;
        const solves = this.library.solves.peek();
        const isReady = () => this.summaries.knowsLatest(solves, ENOUGH);
        const publish = () => batch(() => { this.reviewed.value = this.summaries.reviewed(solves); this.ready.value = isReady(); this.opened.value = true; });
        this.ready.value = isReady();
        await (this.reading ??= this.summaries.load(solves).catch((error: unknown) => {
          // The next time, it's read again.
          this.reading = null;
          throw error;
        }));
        publish();
        let last = Date.now();
        const each = () => {
          if (Date.now() - last < EACH_MS) return;
          last = Date.now();
          publish();
        };
        await this.summaries.catchUp(solves, () => { publish(); return !running.again; }, each);
        if (!running.again) publish();
      }
      this.loaded.value = true;
      this.problem.value = '';
    } catch (error) {
      console.error(error);
      this.health?.note(error);
      this.problem.value = error instanceof Error && error.message ? error.message : 'It couldn’t be worked out.';
    } finally {
      this.running = null;
      batch(() => { this.ready.value = true; this.settled.value = true; this.opened.value = true; });
    }
  }
}

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
