import { signal } from '@preact/signals';

/** What's remembered from one start of the app to the next. Counts, times and messages: nothing of a solve. */
interface Kept {
  /** The version that last ran here, when it began to and how. */
  version: number;
  before: number;
  updatedAt: number;
  how: How;
  restarts: number;
  failed: number;
  error: string;
  errorAt: number;
}
type How = '' | 'at start' | 'in place';

const NOTHING: Kept = { version: 0, before: 0, updatedAt: 0, how: '', restarts: 0, failed: 0, error: '', errorAt: 0 };
const LONGEST = 200;

export interface HealthOptions {
  /** When the version that runs was made. */
  version: number;
  /** The page started anew for this version, without the app being closed. */
  inPlace: boolean;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  key?: string;
  now?: () => number;
}

/**
 * What went wrong behind what's on screen, kept for whoever looks into it: how often the background work had to be
 * started again, how many solves couldn't be reviewed, the last error, and when this version came. Settings shows it as text.
 */
export class Health {
  /** Since the app was opened, and before that. */
  readonly restarts = signal(0);
  readonly failed = signal(0);
  readonly error = signal<{ text: string; at: number } | null>(null);
  private kept: Kept;
  private readonly key: string;
  private readonly now: () => number;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;

  constructor(private readonly options: HealthOptions) {
    this.key = options.key ?? 'health';
    this.now = options.now ?? (() => Date.now());
    this.storage = options.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : options.storage;
    this.kept = this.read();
    if (this.kept.version !== options.version) {
      // The very first start isn't an update.
      const how: How = !this.kept.version ? '' : options.inPlace ? 'in place' : 'at start';
      this.save({ before: this.kept.version, version: options.version, updatedAt: how ? this.now() : 0, how });
    }
    if (this.kept.error) this.error.value = { text: this.kept.error, at: this.kept.errorAt };
  }

  /** The background work didn't answer and was started again. */
  restarted(why: string): void {
    this.restarts.value++;
    this.save({ restarts: this.kept.restarts + 1 });
    this.note(why);
  }

  /** A solve that's there couldn't be reviewed. */
  reviewFailed(error: unknown): void {
    this.failed.value++;
    this.save({ failed: this.kept.failed + 1 });
    this.note(error);
  }

  /** Keeps the last thing that went wrong. Only what it said: no more than a line. */
  note(error: unknown): void {
    const text = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim().slice(0, LONGEST);
    if (!text) return;
    const at = this.now();
    this.error.value = { text, at };
    this.save({ error: text, errorAt: at });
  }

  /** Everything, as lines of text to copy. `waiting` is when a downloaded version that hasn't started yet was made, if there's one. */
  text({ waiting = 0, updates = '' }: { waiting?: number; updates?: string } = {}): string {
    const { kept } = this;
    const error = this.error.value;
    return [
      `Version running: ${stamp(this.options.version)}`,
      `Version waiting: ${waiting ? stamp(waiting) : 'none'}${updates && ` (${updates})`}`,
      `Last updated: ${kept.updatedAt ? `${stamp(kept.updatedAt)}, ${kept.how}, from ${stamp(kept.before)}` : 'not since it was installed'}`,
      `Background restarts: ${this.restarts.value} now, ${kept.restarts} in all`,
      `Reviews failed: ${this.failed.value} now, ${kept.failed} in all`,
      `Last error: ${error ? `${error.text} (${stamp(error.at)})` : 'none'}`,
    ].join('\n');
  }

  private read(): Kept {
    try {
      const found: unknown = JSON.parse(this.storage?.getItem(this.key) ?? 'null');
      if (!found || typeof found !== 'object') return NOTHING;
      const kept = { ...NOTHING };
      for (const name of Object.keys(NOTHING) as (keyof Kept)[]) {
        const value = (found as Record<string, unknown>)[name];
        if (typeof value === typeof NOTHING[name]) (kept as Record<string, unknown>)[name] = value;
      }
      return kept;
    } catch {
      return NOTHING;
    }
  }

  private save(change: Partial<Kept>): void {
    this.kept = { ...this.kept, ...change };
    try { this.storage?.setItem(this.key, JSON.stringify(this.kept)); } catch { /* no room: it's only for looking into things */ }
  }
}

/** A moment as text that reads the same wherever it's pasted. */
const stamp = (ms: number): string => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
