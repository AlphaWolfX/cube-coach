import { batch, computed, signal } from '@preact/signals';
import { AutoBackup } from '../storage/auto';
import { Backup, BackupError, type Restored } from '../storage/backup';
import { GitHubBackup } from '../storage/github';
import type { Store } from '../storage/store';
import type { Library } from './library';
import { plural } from './words';

const KEY = 'githubKey';
const LAST = 'lastBackup';
const OFF = 'Online backup is off.';

export type BackupAction = 'connect' | 'now' | 'restore' | 'forget';

/** Online backup and restore. */
export class OnlineBackup {
  /** `starting` until it's known whether there's a key. */
  readonly state = signal<'starting' | 'off' | 'on'>('starting');
  /** What's being done right now, such as "Restoring…". Empty if nothing is. */
  readonly busy = signal('');
  /** How the last thing that was asked for went. */
  readonly outcome = signal<{ asked: BackupAction; text: string; failed: boolean } | null>(null);
  /** Why the automatic backup isn't working. It keeps trying. */
  readonly problem = signal('');
  readonly lastAt = signal<number | null>(null);
  /** Solves and notes that aren't backed up yet. */
  readonly waiting = signal(0);
  readonly safe = computed(() => this.state.value === 'on' && !this.problem.value && this.waiting.value === 0);

  private auto: AutoBackup | null = null;
  private readonly retry = () => { if (!this.auto) void this.start(); };

  constructor(private readonly store: Store, private readonly library: Library) {}

  /** Turns the online backup back on when the app opens. */
  async start(): Promise<void> {
    // First, so it never looks safe before that's known.
    await this.count();
    this.lastAt.value = (await this.store.setting<number>(LAST)) ?? null;
    const key = await this.store.setting<string>(KEY);
    if (key) {
      await this.turnOn(key).catch((error: Error) => {
        this.problem.value = error.message;
        // Most likely offline. Try again when that changes.
        addEventListener('online', this.retry, { once: true });
      });
    }
    this.state.value = this.auto || key ? 'on' : 'off';
    await this.count();
  }

  /** Something was saved and needs backing up. */
  saved(): void {
    this.auto?.soon();
    void this.count();
  }

  connect(key: string): Promise<boolean> { return this.work('connect', 'Connecting…', () => this.turnOnFirst(key.trim())); }

  now(): Promise<boolean> {
    return this.work('now', 'Backing up…', async () => {
      // Without a connection when the app opened, it hasn't started yet.
      if (!this.auto) await this.start();
      await this.auto?.now();
      if (!this.auto || this.problem.peek()) throw new BackupError(this.problem.peek() || OFF);
      return 'Everything is backed up.';
    });
  }

  restore(): Promise<boolean> {
    return this.work('restore', 'Restoring…', async () => {
      if (!this.auto) throw new BackupError(this.problem.peek() || OFF);
      const { backup } = this.auto;
      return report(await this.bringBack(() => backup.restore((done, total) => { this.busy.value = `Restoring file ${done} of ${total}…`; })));
    });
  }

  forget(): Promise<boolean> {
    return this.work('forget', 'Turning off…', async () => {
      this.auto?.stop();
      this.auto = null;
      await this.store.set(KEY, undefined);
      batch(() => { this.state.value = 'off'; this.problem.value = ''; });
      return 'Online backup is off. Your backups on GitHub are still there.';
    });
  }

  private async turnOn(key: string): Promise<void> {
    const backup = new Backup(this.store, await GitHubBackup.connect(key));
    this.problem.value = '';
    this.auto?.stop();
    const auto = new AutoBackup(backup, () => {
      this.lastAt.value = auto.lastAt ?? this.lastAt.peek();
      this.problem.value = auto.error;
      void this.store.set(LAST, this.lastAt.peek()).catch(console.error);
      void this.count();
    });
    this.auto = auto;
    this.state.value = 'on';
    void auto.now();
  }

  private async turnOnFirst(key: string): Promise<string> {
    if (!key) throw new BackupError('Paste the key first.');
    const target = await GitHubBackup.connect(key);
    const backup = new Backup(this.store, target);
    this.busy.value = 'Checking for earlier backups…';
    const files = await this.bringBack(() => backup.restore());
    // An empty backup needs everything, even what an earlier backup already had.
    if (files.files === 0) await this.store.queueAll(target.id);
    await backup.run();
    await this.store.set(KEY, key);
    await this.turnOn(key);
    return files.changed ? `Connected. ${report(files)}` : 'Connected. Everything is backed up.';
  }

  /** Counts the solves on their own: practice and settings come back too, but nobody counts those. */
  private async bringBack(restore: () => Promise<Restored>): Promise<Restored & { solves: number }> {
    const before = new Map(this.library.solves.peek().map(({ id, updatedAt }) => [id, updatedAt]));
    const restored = await restore();
    await this.library.reload();
    return { ...restored, solves: this.library.solves.peek().filter(({ id, updatedAt }) => before.get(id) !== updatedAt).length };
  }

  /** One thing at a time. True if it worked. */
  private async work(asked: BackupAction, message: string, action: () => Promise<string>): Promise<boolean> {
    if (this.busy.peek()) return false;
    batch(() => { this.busy.value = message; this.outcome.value = null; });
    let failed = false;
    let text: string;
    try {
      text = await action();
    } catch (error) {
      console.error(error);
      failed = true;
      text = error instanceof BackupError ? error.message : `That didn’t work: ${(error as Error).message}`;
    }
    batch(() => { this.busy.value = ''; this.outcome.value = text ? { asked, text, failed } : null; });
    await this.count();
    return !failed;
  }

  private async count(): Promise<void> {
    await this.store.waiting('github').then((list) => { this.waiting.value = list.length; }, console.error);
  }
}

const report = ({ solves, changed, damaged }: Pick<Restored, 'changed' | 'damaged'> & { solves: number }): string => [
  solves ? `${plural(solves, 'solve')} added or updated.` : changed ? 'Up to date.' : 'Nothing new. You already have every solve in it.',
  damaged && `${plural(damaged, 'line')} couldn’t be read.`,
].filter(Boolean).join(' ');
