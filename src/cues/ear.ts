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
/** Errors after which trying again would only fail again. Silence isn't one. */
const HOPELESS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);

/** What someone can say, with what a short word on its own is easily taken for. */
const WORDS = { help: /\bhelp( me)?\b/i, hint: /\b(hints?|hent|mint)\b/i };
export type Word = keyof typeof WORDS;

/** The last of them that was said, if any. Every guess at what it was counts. */
const wordIn = (results: ArrayLike<ArrayLike<{ transcript: string }>>): Word | null => {
  for (const result of Array.from(results).reverse()) for (const { transcript } of Array.from(result)) {
    const word = (['help', 'hint'] as const).find((one) => WORDS[one].test(transcript));
    if (word) return word;
  }
  return null;
};

/** Waits for one of two words: help or hint. Nothing that's heard is kept, and wherever the device can work it out by itself, nothing leaves it. */
export class Ear {
  static get exists(): boolean { return found() !== undefined; }

  private current: Recognition | null = null;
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

  /** Calls `heard` once, when someone says one of them. */
  listen(heard: (word: Word) => void): void {
    this.stop();
    let times = 0;
    let isHopeless = false;
    const start = () => {
      times++;
      this.begin({
        onresult: ({ results }) => {
          const word = wordIn(results);
          if (!word) return;
          this.stop();
          safely(() => heard(word));
        },
        onerror: ({ error }) => { isHopeless = HOPELESS.has(error); },
        onend: () => {
          this.current = null;
          if (!isHopeless && times < MOST_TIMES) this.timer = setTimeout(start, AGAIN_MS);
        },
      });
    };
    start();
  }

  stop(): void {
    clearTimeout(this.timer);
    const { current } = this;
    this.current = null;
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
