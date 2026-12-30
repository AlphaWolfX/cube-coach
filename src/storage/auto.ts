import { type Backup, BackupError } from './backup';

/** A session counts as over after this long without a solve. */
const QUIET_MS = 60_000;

/** Runs a backup after each session, and again whenever an earlier one couldn't finish. */
export class AutoBackup {
  error = '';
  lastAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(readonly backup: Backup, private readonly changed: () => void) {
    addEventListener('online', this.now);
    document.addEventListener('visibilitychange', this.now);
  }

  stop(): void {
    clearTimeout(this.timer);
    removeEventListener('online', this.now);
    document.removeEventListener('visibilitychange', this.now);
  }

  soon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.now, QUIET_MS);
  }

  readonly now = async (): Promise<void> => {
    clearTimeout(this.timer);
    try {
      await this.backup.run();
      this.error = '';
      this.lastAt = Date.now();
    } catch (error) {
      console.error(error);
      this.error = error instanceof BackupError ? error.message : `The backup failed: ${(error as Error).message}`;
    }
    this.changed();
  };
}
