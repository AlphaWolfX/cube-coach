import type { PhoneHeard, Speaker } from './speaker';

/** The parts of the browser's speech recognition that are used. TypeScript doesn't know it yet, because it still goes by two names. */
export interface Recognition {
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

let ids = 0;

/** The installed app's own microphone, used like a browser's. */
export class PhoneRecognition implements Recognition {
  lang = 'en-US';
  // The phone always does it this way.
  continuous = true;
  interimResults = true;
  maxAlternatives = 4;
  onstart: Recognition['onstart'] = null;
  onend: Recognition['onend'] = null;
  onerror: Recognition['onerror'] = null;
  onresult: Recognition['onresult'] = null;
  private readonly id = ++ids;
  private readonly bits: (readonly string[])[] = [];
  private part = NaN;
  private listeners: Promise<{ remove(): Promise<void> }>[] = [];

  private constructor(private readonly native: Speaker) {}

  /** What a browser would have under its own name. */
  static on(native: Speaker): new () => Recognition {
    return class extends PhoneRecognition { constructor() { super(native); } };
  }

  start(): void {
    const { native, id } = this;
    this.listeners = [
      native.addListener('heard', (heard) => { if (heard.id === id) this.hear(heard); }),
      native.addListener('deaf', (who) => { if (who.id === id) this.end(); }),
    ];
    native.listen({ id, language: this.lang }).then(() => this.onstart?.(), (error: { code?: string }) => {
      this.onerror?.({ error: error.code ?? 'audio-capture' });
      this.end();
    }).catch(console.error);
  }

  abort(): void {
    this.native.deafen().catch(console.error);
    this.end();
  }

  private end(): void {
    for (const listener of this.listeners.splice(0)) listener.then((it) => it.remove()).catch(console.error);
    this.onend?.();
  }

  private hear({ part, guesses }: PhoneHeard): void {
    const [before] = this.bits.at(-1) ?? [];
    const [now = ''] = guesses;
    // Some versions of iOS begin the text anew after a pause, some go on with it, and not all of them tell.
    const goesOn = before !== undefined && (part === this.part ? now.length * 2 >= before.length : now.length > before.length && now.startsWith(before));
    this.part = part;
    if (goesOn) this.bits.pop();
    this.bits.push(guesses);
    this.onresult?.({ results: this.bits.map((bit) => bit.map((transcript) => ({ transcript }))) });
  }
}
