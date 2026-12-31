import type { Library } from '../app/library';
import type { Solve } from '../solve/solve';
import { toast } from '../ui';

export const FAILED = 'That didn’t work: try again.';

/** Deletes a solve, or one that was given up, and offers to undo that. Rejects if it's still there, after saying so. */
export async function remove(library: Library, { id }: Solve, said = 'Deleted'): Promise<void> {
  await library.remove(id).catch(failed);
  toast(said, () => void bringBack(library, id));
}

export const bringBack = (library: Library, id: string): Promise<void> => library.bringBack(id).catch(failed).catch(() => {});

function failed(error: unknown): never {
  console.error(error);
  toast(FAILED);
  throw error;
}
