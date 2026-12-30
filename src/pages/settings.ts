import { Capacitor } from '@capacitor/core';
import type { Library } from '../library';
import { AutoBackup } from '../storage/auto';
import { Backup, BackupError, type Restored } from '../storage/backup';
import { FilesBackup } from '../storage/files';
import { fromText, toText } from '../storage/format';
import { GitHubBackup, NEW_KEY_URL } from '../storage/github';
import type { Store } from '../storage/store';
import { $, plural, show } from './dom';

const KEY = 'githubKey';
const LAST = 'lastBackup';

/** Online backup, restore, export and import. */
export class BackupSettings {
  private auto: AutoBackup | null = null;
  private lastAt: number | null = null;
  private waiting = 0;
  private problem = '';

  constructor(private readonly store: Store, private readonly library: Library) {
    $<HTMLAnchorElement>('new-key').href = NEW_KEY_URL;
    $('key-form').addEventListener('submit', (event) => {
      event.preventDefault();
      void this.busy('Connecting…', () => this.connect($<HTMLInputElement>('key').value.trim()));
    });
    $('back-up').addEventListener('click', () => void this.busy('Backing up…', async () => {
      await this.auto!.now();
      return this.auto!.error || 'Everything is backed up.';
    }));
    $('restore').addEventListener('click', () => void this.busy('Restoring…', async () => this.report(await this.restore())));
    $('forget-key').addEventListener('click', () => void this.busy('', async () => {
      this.auto?.stop();
      this.auto = null;
      await this.store.set(KEY, undefined);
      return 'Online backup is off. Your backups on GitHub are still there.';
    }));
    $('export').addEventListener('click', () => void this.busy('Exporting…', () => this.export()));
    $<HTMLInputElement>('import').addEventListener('change', (event) => {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      if (file) void this.busy('Importing…', async () => {
        const { entries, damaged } = fromText(await file.text());
        const changed = await this.store.merge(entries);
        await this.library.reload();
        this.saved();
        return this.report({ changed, damaged });
      }).then(() => { input.value = ''; });
    });
  }

  /** Turns the online backup back on when the app opens. */
  async start(): Promise<void> {
    this.lastAt = (await this.store.setting<number>(LAST)) ?? null;
    const key = await this.store.setting<string>(KEY);
    if (key) {
      await this.turnOn(key).catch((error: Error) => {
        this.problem = error.message;
        // Most likely offline. Try again when that changes.
        addEventListener('online', () => void this.start(), { once: true });
      });
    }
    await this.update();
  }

  /** Something was saved and needs backing up. */
  saved(): void {
    this.auto?.soon();
    void this.update();
  }

  private async turnOn(key: string): Promise<Backup> {
    const backup = new Backup(this.store, await GitHubBackup.connect(key));
    this.problem = '';
    this.auto?.stop();
    this.auto = new AutoBackup(backup, () => {
      this.lastAt = this.auto?.lastAt ?? this.lastAt;
      void this.store.set(LAST, this.lastAt);
      void this.update();
    });
    void this.auto.now();
    return backup;
  }

  private async connect(key: string): Promise<string> {
    if (!key) return 'Paste the key first.';
    const target = await GitHubBackup.connect(key);
    const backup = new Backup(this.store, target);
    show('backup-result', 'Checking for earlier backups…');
    const files = await backup.restore();
    // An empty backup needs everything, even what an earlier backup already had.
    if (files.files === 0) await this.store.queueAll(target.id);
    await backup.run();
    await this.store.set(KEY, key);
    $<HTMLInputElement>('key').value = '';
    await this.library.reload();
    await this.turnOn(key);
    return files.changed ? `Connected. ${this.report(files)}` : 'Connected. Everything is backed up.';
  }

  private async restore(): Promise<Restored> {
    const restored = await this.auto!.backup.restore((done, total) => show('backup-result', `Restoring file ${done} of ${total}…`));
    await this.library.reload();
    return restored;
  }

  private report({ changed, damaged }: Pick<Restored, 'changed' | 'damaged'>): string {
    return [
      changed ? `${plural(changed, 'solve')} added or updated.` : 'Nothing new. You already have every solve in it.',
      damaged && `${plural(damaged, 'line')} couldn’t be read.`,
    ].filter(Boolean).join(' ');
  }

  private async export(): Promise<string> {
    const solves = await this.store.all();
    if (!solves.length) return 'There’s nothing to export yet.';
    const text = toText(await this.store.entries(solves.map(({ id }) => id)));
    const name = `cube-coach-${new Date().toISOString().slice(0, 10)}.jsonl`;
    if (Capacitor.isNativePlatform()) {
      await new FilesBackup().export(name, text);
      return `Saved as ${name}. Find it in the Files app, under On My iPhone, Cube Coach.`;
    }
    const file = new File([text], name, { type: 'text/plain' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return 'Exported.';
      } catch (error) {
        if ((error as Error).name === 'AbortError') return '';
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return `Exported ${plural(solves.length, 'solve')}.`;
  }

  private async busy(message: string, work: () => Promise<string>): Promise<void> {
    const buttons = [...$('page-settings').querySelectorAll<HTMLButtonElement>('section.backup button')];
    buttons.forEach((b) => { b.disabled = true; });
    show('backup-result', message);
    try {
      show('backup-result', await work());
    } catch (error) {
      console.error(error);
      show('backup-result', error instanceof BackupError ? error.message : `That didn’t work: ${(error as Error).message}`);
    }
    buttons.forEach((b) => { b.disabled = false; });
    await this.update();
  }

  async update(): Promise<void> {
    this.waiting = (await this.store.waiting('github').catch(() => [])).length;
    const connected = this.auto !== null;
    const saved = this.library.current.length ? 'Saved on this device. ' : '';
    const last = this.lastAt && new Date(this.lastAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const error = this.auto?.error || this.problem;
    show('backup-status', error
      || (!connected ? `${saved}Online backup is off.`
        : this.waiting ? `${saved}${plural(this.waiting, 'solve')} waiting to be backed up.`
          : `Backed up${last ? `, ${last}` : ''}.`));
    $('backup-status').classList.toggle('problem', !!error);
    $('key-form').hidden = connected;
    $('backup-on').hidden = !connected;
  }
}
