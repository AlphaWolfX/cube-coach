import type { Request } from './worker';

/** Makes scrambles in the background, because finding one can take a moment. */
export interface Scrambler {
  scramble(): Promise<string>;
  /** Turns that take a cube from one state to another. */
  path(from: string, to: string): Promise<string>;
}

export function startScrambler(): Scrambler {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve: (turns: string) => void; reject: (error: Error) => void }>();
  let last = 0;

  worker.onmessage = ({ data }: MessageEvent<{ id: number; turns?: string; error?: string }>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.turns !== undefined) request?.resolve(data.turns);
    else request?.reject(new Error(data.error));
  };
  worker.onerror = (event) => {
    for (const { reject } of waiting.values()) reject(new Error(event.message || 'The scrambler couldn’t start.'));
    waiting.clear();
  };

  const ask = (request: Request) => new Promise<string>((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    worker.postMessage({ id: last, request });
  });

  // One scramble is always made ahead, so the next solve never waits.
  let next = ask({ kind: 'scramble' });
  next.catch(() => {});
  return {
    scramble() {
      const ready = next.catch(() => ask({ kind: 'scramble' }));
      next = ready.then(() => ask({ kind: 'scramble' }));
      next.catch(() => {});
      return ready;
    },
    path: (from, to) => ask({ kind: 'path', from, to }),
  };
}
