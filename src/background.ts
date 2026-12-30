/** Calls functions that run in a worker, so that slow work never holds up drawing. */

type Functions = Record<string, (...args: never[]) => unknown>;
type Request = { id: number; name: string; args: unknown[] };
type Reply = { id: number; value: unknown } | { id: number; error: string };

/** Asks for one of the worker's functions by name. Everything passed in and out has to be plain data. */
export type Ask<F extends Functions> = <K extends keyof F & string>(name: K, ...args: Parameters<F[K]>) => Promise<Awaited<ReturnType<F[K]>>>;

/** Call this in the worker. It answers in the order it was asked, except where a function waits. */
export function serve(functions: Functions): void {
  const scope = self as unknown as { onmessage: (e: MessageEvent<Request>) => void; postMessage: (reply: Reply) => void };
  scope.onmessage = async ({ data: { id, name, args } }) => {
    try {
      scope.postMessage({ id, value: await functions[name](...args as never[]) });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}

/** The other end. */
export function askWorker<F extends Functions>(worker: Worker): Ask<F> {
  const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  let last = 0;
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if ('error' in data) request?.reject(new Error(data.error));
    else request?.resolve(data.value as never);
  };
  worker.onerror = (event) => {
    for (const { reject } of waiting.values()) reject(new Error(event.message || 'The background work couldn’t start.'));
    waiting.clear();
  };
  return (name, ...args) => new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    worker.postMessage({ id: last, name, args } satisfies Request);
  });
}
