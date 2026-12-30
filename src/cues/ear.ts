import { safely } from './safely';

/** The parts of the browser's speech recognition that are used. TypeScript doesn't know it yet, because it still goes by two names. */
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  start(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  /** Newer browsers can say whether the device does it by itself. */
  available?(options: { langs: string[]; processLocally: boolean }): Promise<string>;
}

const found = (): RecognitionClass | undefined => {
  const page = globalThis as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return page.SpeechRecognition ?? page.webkitSpeechRecognition;
};

const LANGUAGE = 'en-US';
/** Whoever hasn't answered the question by then isn't going to. */
const ASKING_MS = 60_000;
/** Browsers stop listening after a while of silence. So it begins again, long enough for the slowest solve, but not for ever. */
const MOST_TIMES = 40;
const AGAIN_MS = 250;
/** One that ends sooner than this never really began, and after this many of those there's no use in going on. */
const SHORT_MS = 1_000;
const MOST_FAILS = 2;
/** Whoever says it twice within this long means it once. Browsers also give the same words more than once. */
const SAME_MS = 1_500;
/** Errors after which trying again would only fail again. Silence isn't one. */
const HOPELESS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);

/** What someone can say, with what a short word on its own is easily taken for. */
const WORDS = { help: /\bhelp( me)?\b/i, hint: /\b(hints?|hent|mint)\b/i };
export type Word = keyof typeof WORDS;

type Guesses = ArrayLike<{ transcript: string }>;

/** How often one of them was said in this bit of speech. Every guess at what it was counts, and the one that heard the most decides. */
const countIn = (guesses: Guesses, word: Word): number =>
  Math.max(0, ...Array.from(guesses, ({ transcript }) => transcript.match(new RegExp(WORDS[word], 'gi'))?.length ?? 0));

/**
 * Waits for one of two words: help or hint. Nothing that's heard is kept, and wherever the device can work it out by
 * itself, nothing leaves it. Many phones make a sound whenever the microphone goes on or off, so once it's on it stays
 * on, whatever is heard or said in the meantime, until `stop`.
 */
export class Ear {
  static get exists(): boolean { return found() !== undefined; }

  private current: Recognition | null = null;
  private heard: ((word: Word) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isLocal = false;

  /** Starts for a moment, which makes the browser ask. True if it may listen. */
  ask(): Promise<boolean> {
    this.stop();
    return new Promise((resolve) => {
      const done = (may: boolean) => {
        this.stop();
        resolve(may);
      };
      // Right away, because it only counts in a tap.
      const recognition = this.begin({ onstart: () => done(true), onerror: () => done(false), onend: () => done(false) });
      if (!recognition) return resolve(false);
      this.timer = setTimeout(() => done(false), ASKING_MS);
      void this.findOut();
    });
  }

  /** Calls `heard` whenever someone says one of them, until `stop`. If it's listening already, it only tells someone else from now on. */
  listen(heard: (word: Word) => void): void {
    const isOn = !!this.heard;
    this.heard = heard;
    if (isOn) return;
    let [times, fails, lastAt] = [0, 0, -Infinity];
    const start = () => {
      times++;
      const begunAt = performance.now();
      let isHopeless = false;
      /** What was heard in each bit of speech so far: they come again and again, with a better guess. */
      const before: Record<Word, number>[] = [];
      this.begin({
        onresult: ({ results }) => {
          let last: Word | null = null;
          Array.from(results).forEach((guesses, i) => {
            const counts = before[i] ??= { help: 0, hint: 0 };
            for (const word of ['hint', 'help'] as const) {
              const count = countIn(guesses, word);
              if (count > counts[word]) [counts[word], last] = [count, word];
            }
          });
          const now = performance.now();
          if (!last || now - lastAt < SAME_MS) return;
          lastAt = now;
          safely(() => this.heard?.(last!));
        },
        onerror: ({ error }) => { isHopeless = HOPELESS.has(error); },
        onend: () => {
          this.current = null;
          fails = performance.now() - begunAt < SHORT_MS ? fails + 1 : 0;
          if (!isHopeless && fails < MOST_FAILS && times < MOST_TIMES) this.timer = setTimeout(start, AGAIN_MS);
        },
      });
    };
    start();
  }

  stop(): void {
    clearTimeout(this.timer);
    const { current } = this;
    this.current = this.heard = null;
    if (!current) return;
    // It would still say how it ended.
    Object.assign(current, { onstart: null, onend: null, onerror: null, onresult: null });
    safely(() => current.abort());
  }

  private begin(on: Partial<Pick<Recognition, 'onstart' | 'onend' | 'onerror' | 'onresult'>>): Recognition | null {
    const Class = found();
    if (!Class) return null;
    try {
      const recognition = new Class();
      Object.assign(recognition, { lang: LANGUAGE, continuous: true, interimResults: true, maxAlternatives: 4, ...(this.isLocal && { processLocally: true }) }, on);
      this.current = recognition;
      recognition.start();
      return recognition;
    } catch (error) {
      console.error(error);
      this.current = null;
      return null;
    }
  }

  private async findOut(): Promise<void> {
    const state = await found()?.available?.({ langs: [LANGUAGE], processLocally: true }).catch(() => '');
    this.isLocal = state === 'available';
  }
}
