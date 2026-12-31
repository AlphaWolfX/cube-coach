import { signal } from '@preact/signals';
import { sha256 } from './hash';

/** One file of a web part. */
export interface Listed { path: string; size: number; sha256: string }
/** What a version of the web part is made of. It's `update.json`, beside index.html; vite.config.ts writes it. */
export interface Listing {
  /** When its last change was made, in milliseconds. A later one is a newer one. */
  made: number;
  /** What it needs from the app around it: SHELL in vite.config.ts. */
  shell: number;
  files: readonly Listed[];
}

/** Where a web part can be read from. */
export interface Site {
  listing(): Promise<unknown>;
  file(path: string): Promise<ArrayBuffer>;
}
/** Where downloaded ones are kept, a folder each. */
export interface Shelf {
  names(): Promise<string[]>;
  write(name: string, path: string, bytes: ArrayBuffer): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Nothing happens if it isn't there. */
  remove(name: string): Promise<void>;
}
/** The app around the web part: UpdatesPlugin in ios/App/App/MainViewController.swift. */
export interface Around {
  state(): Promise<{
    /** What it offers: `shell` of WebPart there. */
    shell: number;
    /** The downloaded one this start began with. Empty for the one the app came with. */
    started: string;
    /** The one the next start begins with, if it's another. */
    waiting: string;
    /** One that never drew, and so isn't taken again. */
    failed: string;
    /** Whether what runs has shown that it draws. */
    drawn?: boolean;
  }>;
  /** The next start begins with this one. Rejects if it isn't whole, isn't newer than the app's own or needs more than the app offers. */
  use(options: { name: string }): Promise<void>;
  /** Starts the page anew, with the one that's waiting. */
  restart(): Promise<void>;
  /** The page of this downloaded one is there. Without this, the app goes back to the web part it came with. */
  drawn(options: { name: string }): Promise<void>;
}

export type UpdateState =
  | { is: 'unknown' | 'checking' | 'current' }
  /** Downloaded. It's what the next start begins with. */
  | { is: 'ready'; made: number }
  | { is: 'failed'; why: string };

export interface UpdateOptions {
  /** When the web part that runs was made. */
  made: number;
  site: Site;
  /** The web part that runs, to copy what hasn't changed instead of downloading it. */
  own?: Site;
  shelf: Shelf;
  around: Around;
  /** Nothing is going on that starting anew would take away. */
  isCalm: () => boolean;
  /** Lets go of the cube and the voice, as closing the app would. */
  letGo: () => Promise<void>;
  /** The page didn't start anew after all. */
  takeBack: () => Promise<void>;
  now?: () => number;
}

/** A folder's name says when its web part was made. */
export const nameOf = (made: number): string => `v${made}`;
const madeOf = (name: string): number => (/^v\d+$/.test(name) ? Number(name.slice(1)) : 0);
/** A download that isn't finished. */
const PART = '.part';
/** Not more often than this, however often the app comes back. */
export const CHECK_EVERY = 5 * 60_000;
/** A page that starts anew is only no surprise this soon after the app was opened or came back. */
export const SOON = 20_000;
const MOST_FILES = 2_000;
const LARGEST = 60 * 2 ** 20;

const FILE = /^[\w@+-][\w@+.-]*$/;
/** The listing if it's one, with nothing in it that could lead out of its folder. */
export function readListing(found: unknown): Listing {
  const wrong = new Error('The list of files can’t be read');
  if (typeof found !== 'object' || found === null) throw wrong;
  const { made, shell, files } = found as Partial<Record<keyof Listing, unknown>>;
  if (!Number.isSafeInteger(made) || (made as number) <= 0 || !Number.isSafeInteger(shell) || (shell as number) < 0) throw wrong;
  if (!Array.isArray(files) || files.length === 0 || files.length > MOST_FILES) throw wrong;
  let whole = 0;
  const seen = new Set<string>();
  const read = files.map((file: Partial<Listed> | null): Listed => {
    const { path, size, sha256: hash } = file ?? {};
    if (typeof path !== 'string' || path.length > 200 || !path.split('/').every((part) => FILE.test(part) && !part.startsWith('.')) || path === 'update.json' || seen.has(path)) throw wrong;
    if (!Number.isSafeInteger(size) || size! < 0 || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) throw wrong;
    seen.add(path);
    whole += size!;
    return { path, size: size!, sha256: hash };
  });
  if (!seen.has('index.html') || whole > LARGEST) throw wrong;
  return { made: made as number, shell: shell as number, files: read };
}

/**
 * Keeps the installed app's web part as new as the published one, without the app being built or installed again.
 * A newer one is downloaded whole into a folder of its own and checked file by file before anything starts from it.
 * It begins at the next start of the app, or by starting the page anew while nothing is going on.
 */
export class Updates {
  readonly state = signal<UpdateState>({ is: 'unknown' });
  private readonly now: () => number;
  private checking: Promise<void> | null = null;
  private checked = -Infinity;
  /** When the app was opened or last came back. */
  private since = -Infinity;
  private restarted = false;

  constructor(private readonly options: UpdateOptions) {
    this.now = options.now ?? (() => Date.now());
  }

  /** The app was opened, or came back to the front: look for a newer one, and begin with it if that's no surprise. */
  async cameBack(): Promise<void> {
    this.since = this.now();
    // One that was downloaded earlier needs no waiting for.
    await this.settle();
    if (this.now() - this.checked < CHECK_EVERY) return;
    await this.check();
    await this.settle();
  }

  /** Looks at the site and downloads what's newer. Whatever goes wrong, what runs stays as it is. */
  check(): Promise<void> {
    this.checking ??= this.look().catch((error: unknown) => {
      this.state.value = { is: 'failed', why: error instanceof Error && error.message ? error.message : 'It couldn’t look for a newer version' };
    }).finally(() => { this.checking = null; });
    return this.checking;
  }

  /** Starts the page anew with what was downloaded, unless that would take something away or come as a surprise. */
  async settle(): Promise<void> {
    const { around, isCalm, letGo, takeBack } = this.options;
    if (this.state.peek().is !== 'ready' || this.restarted || this.now() - this.since > SOON || !isCalm()) return;
    this.restarted = true;
    // If it can't, the next start of the app does it.
    if (!await around.state().then(({ waiting }) => waiting, () => '')) return;
    await letGo().catch(() => {});
    await around.restart().catch(() => takeBack().catch(() => {}));
  }

  /** The page is there. */
  async drawn(): Promise<void> {
    const { around } = this.options;
    await around.state().then(({ started }) => around.drawn({ name: started })).catch(() => {});
  }

  private async look(): Promise<void> {
    const { made, site, around } = this.options;
    if (this.state.peek().is !== 'ready') this.state.value = { is: 'checking' };
    const { shell, started, waiting, failed } = await around.state();
    const have = Math.max(made, madeOf(waiting));
    const answer = await site.listing().catch(() => { throw new Error('No connection to look for a newer version'); });
    const listing = readListing(answer);
    this.checked = this.now();
    const name = nameOf(listing.made);
    // Never an older one, and never the same again.
    if (listing.made <= have) {
      this.state.value = madeOf(waiting) > made ? { is: 'ready', made: madeOf(waiting) } : { is: 'current' };
      return;
    }
    if (listing.shell > shell) throw new Error('The newest version needs the app installed anew');
    if (name === failed) throw new Error('The newest version didn’t start, so this one stays');
    await this.download(listing, name);
    await around.use({ name });
    this.state.value = { is: 'ready', made: listing.made };
    await this.tidy([name, started]);
  }

  private async download(listing: Listing, name: string): Promise<void> {
    const { shelf } = this.options;
    const part = `${name}${PART}`;
    await shelf.remove(part);
    const own = await this.ownFiles();
    for (const file of listing.files) await shelf.write(part, file.path, await this.bytesOf(file, own));
    await shelf.write(part, 'update.json', new TextEncoder().encode(JSON.stringify(listing)).buffer as ArrayBuffer);
    await shelf.remove(name);
    await shelf.rename(part, name);
  }

  /** What the running web part has, by what's in it. */
  private async ownFiles(): Promise<ReadonlyMap<string, string>> {
    try {
      const { files } = readListing(await this.options.own!.listing());
      return new Map(files.map(({ path, sha256: hash, size }) => [`${hash} ${size}`, path]));
    } catch {
      return new Map();
    }
  }

  /** A file as the listing describes it, or an error. Nothing else is ever stored. */
  private async bytesOf(file: Listed, own: ReadonlyMap<string, string>): Promise<ArrayBuffer> {
    const isRight = async (bytes: ArrayBuffer) => bytes.byteLength === file.size && await sha256(bytes) === file.sha256;
    const same = own.get(`${file.sha256} ${file.size}`);
    if (same !== undefined) {
      const copy = await this.options.own!.file(same).catch(() => null);
      if (copy && await isRight(copy)) return copy;
    }
    const bytes = await this.options.site.file(file.path).catch(() => { throw new Error('The connection broke off while downloading'); });
    if (!await isRight(bytes)) throw new Error('A downloaded file wasn’t whole, so this version stays');
    return bytes;
  }

  /** Away with everything but these, and whatever was begun and never finished. */
  private async tidy(keep: readonly string[]): Promise<void> {
    const { shelf } = this.options;
    for (const name of await shelf.names().catch(() => [])) if (!keep.includes(name)) await shelf.remove(name).catch(() => {});
  }
}
