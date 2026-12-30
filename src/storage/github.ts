import { BackupError, type BackupTarget } from './backup';
import { backupName } from './format';

export const BACKUP_REPO = 'cube-coach-data';
const API = 'https://api.github.com';
const FOLDER = 'solves/';

/** Where to make that repository, already named and private. */
export const NEW_REPO_URL = `https://github.com/new?${new URLSearchParams({
  name: BACKUP_REPO, description: 'Solves from Cube Coach', visibility: 'private',
})}`;

/** Where to make a key that can only read and write files. The person picks the one repository. */
export const NEW_KEY_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: 'Cube Coach backup',
  description: `Lets the Cube Coach app save solves to ${BACKUP_REPO}`,
  expires_in: 'none',
  contents: 'write',
})}`;

const offline = 'Couldn’t reach GitHub. The backup will run when you’re online.';

/** Keeps backups in the person's own private GitHub repository. */
export class GitHubBackup implements BackupTarget {
  readonly id = 'github';

  private constructor(private readonly key: string, private readonly repo: string) {}

  /** Checks the key and the repository before anything is sent there. */
  static async connect(key: string): Promise<GitHubBackup> {
    const { login } = await (await request(key, '/user')).json() as { login: string };
    const target = new GitHubBackup(key, `${login}/${BACKUP_REPO}`);
    await target.checkPrivate();
    return target;
  }

  private async checkPrivate(): Promise<string> {
    const response = await request(this.key, `/repos/${this.repo}`, {}, [404]);
    if (response.status === 404) {
      throw new BackupError(`This key can’t open ${this.repo}. Create that repository, and choose it when you make the key.`);
    }
    const repo = await response.json() as { private: boolean; default_branch: string };
    if (!repo.private) throw new BackupError(`${this.repo} is public. Make it private first, so your solves stay yours.`);
    return repo.default_branch;
  }

  async save(text: string): Promise<void> {
    // Checked every time, because a repository can be made public later.
    await this.checkPrivate();
    const now = new Date();
    const path = `${FOLDER}${now.toISOString().slice(0, 7)}/${backupName(now)}`;
    const body = JSON.stringify({ message: 'Back up solves', content: toBase64(text) });
    for (let attempt = 1; ; attempt++) {
      try {
        // 409: something else was being saved. 422: an earlier attempt did arrive, only its answer was lost.
        const { status } = await request(this.key, `/repos/${this.repo}/contents/${path}`, { method: 'PUT', body },
          attempt > 1 ? [409, 422] : [409]);
        if (status !== 409) return;
        if (attempt === 4) throw new BackupError('GitHub is busy. The backup will try again later.');
      } catch (error) {
        if (attempt === 4 || (error instanceof BackupError && error.message !== offline)) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }

  async load(progress?: (done: number, total: number) => void): Promise<string[]> {
    const branch = await this.checkPrivate();
    const response = await request(this.key, `/repos/${this.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {}, [404, 409]);
    // An empty repository has no files to list yet.
    if (!response.ok) return [];
    const { tree, truncated } = await response.json() as { tree: { path: string; type: string; sha: string }[]; truncated: boolean };
    if (truncated) throw new BackupError('There are too many backup files to list at once.');
    const files = tree.filter((file) => file.type === 'blob' && file.path.startsWith(FOLDER) && file.path.endsWith('.jsonl'));

    const texts = new Array<string>(files.length);
    let next = 0;
    let done = 0;
    progress?.(0, files.length);
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < files.length) {
        const i = next++;
        const headers = { Accept: 'application/vnd.github.raw+json' };
        texts[i] = await (await request(this.key, `/repos/${this.repo}/git/blobs/${files[i].sha}`, { headers })).text();
        progress?.(++done, files.length);
      }
    }));
    return texts;
  }
}

async function request(key: string, path: string, init: RequestInit = {}, allowed: number[] = []): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      cache: 'no-store',
      ...init,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, ...init.headers },
    });
  } catch {
    throw new BackupError(offline);
  }
  if (response.ok || allowed.includes(response.status)) return response;
  if (response.status === 401) throw new BackupError('GitHub didn’t accept this backup key. Make a new one.');
  if (response.status === 403 || response.status === 429) {
    throw new BackupError(response.headers.get('x-ratelimit-remaining') === '0'
      ? 'GitHub’s hourly limit is used up. The backup will try again later.'
      : 'The backup key isn’t allowed to save files. Make a new one with Contents set to “Read and write”.');
  }
  throw new BackupError(`GitHub answered with error ${response.status}. The backup will try again later.`);
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
