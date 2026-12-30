import { Capacitor } from '@capacitor/core';
import { FilesBackup } from '../storage/files';

/** Gives a text file to the person, and says where it went. Empty if they changed their mind. */
export async function shareFile(name: string, text: string): Promise<string> {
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
  return 'Exported.';
}
