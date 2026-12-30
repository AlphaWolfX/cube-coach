import { askWorker } from '../background';
import type { ScrambleFunctions } from './worker';

/** Makes scrambles in the background, because finding one can take a moment. */
export interface Scrambler {
  scramble(): Promise<string>;
  /** Turns that take a cube from one state to another. */
  path(from: string, to: string): Promise<string>;
}

export function startScrambler(): Scrambler {
  const ask = askWorker<ScrambleFunctions>(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  // One scramble is always made ahead, so the next solve never waits.
  let next = ask('scramble');
  next.catch(() => {});
  return {
    scramble() {
      const ready = next.catch(() => ask('scramble'));
      next = ready.then(() => ask('scramble'));
      next.catch(() => {});
      return ready;
    },
    path: (from, to) => ask('path', from, to),
  };
}
