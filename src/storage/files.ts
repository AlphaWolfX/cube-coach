import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { BackupTarget } from './backup';

const FOLDER = 'Solves';

/**
 * iPhone app only: a second copy as ordinary files, shown in the Files app under
 * Cube Coach. iPhone may clear a web view's database when space runs low, but not these.
 */
export class FilesBackup implements BackupTarget {
  readonly id = 'files';

  async save(text: string): Promise<void> {
    await Filesystem.appendFile({
      path: `${FOLDER}/${new Date().toISOString().slice(0, 10)}.jsonl`,
      // On a new line, in case the last time ended halfway.
      directory: Directory.Documents, encoding: Encoding.UTF8, data: `\n${text}`,
    }).catch(async () => {
      // The folder isn't there the first time, and appending can't create it.
      await Filesystem.writeFile({
        path: `${FOLDER}/${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.jsonl`,
        directory: Directory.Documents, encoding: Encoding.UTF8, data: text, recursive: true,
      });
    });
  }

  async load(): Promise<string[]> {
    const { files } = await Filesystem.readdir({ path: FOLDER, directory: Directory.Documents })
      .catch(() => ({ files: [] as { name: string }[] }));
    const texts: string[] = [];
    for (const { name } of files.filter((file) => file.name.endsWith('.jsonl'))) {
      const { data } = await Filesystem.readFile({ path: `${FOLDER}/${name}`, directory: Directory.Documents, encoding: Encoding.UTF8 });
      texts.push(data as string);
    }
    return texts;
  }

  async export(name: string, text: string): Promise<void> {
    await Filesystem.writeFile({ path: name, directory: Directory.Documents, encoding: Encoding.UTF8, data: text });
  }
}
