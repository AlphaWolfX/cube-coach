import { type ReadonlySignal, computed, signal } from '@preact/signals';
import { type Notes, loadAims, nextTarget, saveAim, wayTo } from '../training';

/** What someone who does CFOP goes for, one after the other. From there on it's the next whole five seconds. */
const STAGES = [40_000, 30_000];
const nextGoal = (average: number): number => STAGES.find((stage) => average >= stage) ?? nextTarget(average);

/** The average they're working towards, in milliseconds. Until they choose one, and again once they're there, it's the next stage. */
export class Goal {
  readonly time: ReadonlySignal<number>;
  /** What practice aims for now: a goal far off is reached five seconds at a time. */
  readonly next: ReadonlySignal<number>;
  /** The slowest one still worth aiming for. */
  get nearest(): number { return Math.max(nextTarget(this.average.value), nextGoal(this.average.value)); }
  private readonly chosen = signal<number | null>(null);

  constructor(private readonly average: ReadonlySignal<number>, private readonly notes: Notes) {
    this.time = computed(() => {
      const [now, chosen] = [this.average.value, this.chosen.value];
      return chosen !== null && chosen <= now ? chosen : nextGoal(now);
    });
    this.next = computed(() => wayTo(this.time.value, this.average.value, this.average.value).next);
  }

  /** It's a note, so it comes back with a backup. */
  async load(): Promise<void> {
    const aim = (await loadAims(this.notes)).find(({ kind }) => kind === 'average');
    if (aim?.kind === 'average') this.chosen.value = aim.ms;
  }

  choose(ms: number): void {
    this.chosen.value = ms;
    saveAim(this.notes, { kind: 'average', ms }).catch(console.error);
  }
}
