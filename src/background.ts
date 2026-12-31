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

/** The worker itself gave no answer, however often it was started. Not the question's fault: asking again later may work. */
export class Unanswered extends Error {}

/** How long to wait for any answer before the worker is taken for gone: the first one, then each one started in its place. */
export const PATIENCE: readonly number[] = [6_000, 12_000, 24_000];

export interface Trouble {
  /** Started again, or given up after the last one stayed silent too. */
  what: 'again' | 'gave up' | 'error';
  why: string;
}

export interface AskOptions {
  patience?: readonly number[];
  /** Told whenever the worker had to be started again, gave up, or said that something broke in it. */
  trouble?: (trouble: Trouble) => void;
}

/**
 * The other end. Given a way to start the worker, one that doesn't answer is started again and asked again; if none answers,
 * what was asked fails with `Unanswered`, and the next question starts over with a new one. Nothing ever waits for good.
 * Given a worker, it's as patient as that worker is slow.
 */
export function askWorker<F extends Functions>(start: Worker | (() => Worker), { patience = PATIENCE, trouble }: AskOptions = {}): Ask<F> {
  const make = typeof start === 'function' ? start : null;
  const waiting = new Map<number, { request: Request; resolve: (value: never) => void; reject: (error: Error) => void }>();
  let last = 0;
  /** How many were started in a row without an answer from any. */
  let tries = 0;
  let worker: Worker | null = null;
  let answered = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const watch = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (make && waiting.size) timer = setTimeout(() => silent('It didn’t answer'), patience[Math.min(tries, patience.length - 1)]);
  };
  const failAll = (error: Error) => {
    const all = [...waiting.values()];
    waiting.clear();
    for (const { reject } of all) reject(error);
  };
  const stop = () => {
    if (!worker) return;
    worker.onmessage = worker.onerror = null;
    worker.terminate();
    worker = null;
  };
  /** The worker at hand is no use. Another one gets everything that's waiting, unless enough have been tried. */
  const silent = (why: string) => {
    stop();
    if (tries + 1 >= patience.length) {
      tries = 0;
      trouble?.({ what: 'gave up', why });
      failAll(new Unanswered('The background work isn’t answering.'));
      return watch();
    }
    tries++;
    trouble?.({ what: 'again', why });
    for (const { request } of waiting.values()) running().postMessage(request);
    watch();
  };
  const running = (): Worker => {
    if (worker) return worker;
    const one = worker = make ? make() : start as Worker;
    answered = false;
    one.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (one !== worker) return;
      answered = true;
      tries = 0;
      const request = waiting.get(data.id);
      waiting.delete(data.id);
      watch();
      if ('error' in data) request?.reject(new Error(data.error));
      else request?.resolve(data.value as never);
    };
    one.onerror = (event) => {
      if (one !== worker) return;
      const why = event.message || 'The background work couldn’t start.';
      if (!make) return failAll(new Error(why));
      // Without a message it never started. With one it's alive, and only something beside the answers broke: its silence would tell.
      if (!answered && !event.message) return silent(why);
      trouble?.({ what: 'error', why });
    };
    return one;
  };
  // At once, so that it's warm by the first question.
  try { running(); } catch { /* the first question says so */ }

  return (name, ...args) => new Promise((resolve, reject) => {
    const request: Request = { id: ++last, name, args };
    const isFirst = !waiting.size;
    waiting.set(request.id, { request, resolve, reject });
    try {
      running().postMessage(request);
    } catch (error) {
      // What can't be sent can't be answered: say so now.
      waiting.delete(request.id);
      return reject(error instanceof Error ? error : new Error(String(error)));
    }
    if (isFirst) watch();
  });
}
