import { INSPECTION_LINES } from './calls';
import { safely } from './safely';
import { type Speaker, speaker } from './speaker';
import { ownLanguage, pickVoice, region } from './voices';

/** Some phones lose a line that starts right after another was cut off. */
const AFTER_CANCEL_MS = 60;
/** iPhones sometimes never say that a line has ended. No voice takes longer than this, or than so long for each letter. */
const GIVE_UP_AFTER_MS = 10_000;
const LETTER_MS = 150;

/** What to say. A function is asked when it's about to be said, for what's right by then, and '' if there's nothing to say any more. */
export type Words = string | (() => string);

interface Line {
  words: Words;
  /** Called when it's over, said or not, but not if another line took its place. */
  over: (() => void) | undefined;
  /** It's being said. Until then a newer one can still take its place. */
  isOut: boolean;
  timer?: ReturnType<typeof setTimeout>;
  /** Kept, because browsers drop the end event of a line nothing refers to. */
  utterance?: SpeechSynthesisUtterance;
}

/** Says one line at a time, to its end. In the meantime only the newest one waits: whoever turns faster than it speaks doesn't want to hear what they've done already. */
export class Voice {
  /** The one they chose, or empty for the best there is. */
  chosen = '';
  private line: Line | null = null;
  private waiting: Line | null = null;
  private unlocked = false;
  /** The voice that was made ready. */
  private prepared: string | null = null;
  /** The installed app speaks by itself, everything else through the browser. */
  private readonly native = speaker();

  /** Whether the phone has voices. The list can be empty at first, so asking also makes it load. */
  get ready(): boolean { return !!this.native || supported() && speechSynthesis.getVoices().length > 0; }
  /** Something is being said, or about to be. */
  get isTalking(): boolean { return !!this.line; }

  /**
   * iPhone browsers only allow speech once some has started in a real tap, so call this in every one. In the installed app it
   * makes the voice ready, which takes the first line much longer than the others, and the calls that have to come on time.
   */
  unlock(): void {
    if (this.native && this.prepared !== this.chosen) {
      this.prepared = this.chosen;
      this.native.prepare({ lines: INSPECTION_LINES, voice: this.chosen }).catch(console.error);
    }
    if (this.native || this.unlocked || !supported() || this.line) return;
    const silence = new SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    silence.onerror = ({ error }) => { if (error === 'not-allowed') this.unlocked = false; };
    this.unlocked = accepted(silence);
    speechSynthesis.getVoices();
  }

  /** Says it once the line before it has ended, unless there's a newer one by then. */
  say(words: Words, over?: () => void): void {
    if (this.line?.utterance && !isBusy()) this.end(this.line);
    const { line } = this;
    if (line?.isOut) this.waiting = { words, over, isOut: false };
    else if (line) Object.assign(line, { words, over });
    else this.begin({ words, over, isOut: false });
  }

  /** Says it instead of whatever is being said. */
  interrupt(words: string, over?: () => void): void { this.begin({ words, over, isOut: true }); }

  /** What's being said is the last of it. */
  finish(): void {
    this.waiting = null;
    if (this.line?.isOut) return;
    clearTimeout(this.line?.timer);
    this.line = null;
  }

  /** Stops talking at once. */
  stop(): void {
    const { line } = this;
    clearTimeout(line?.timer);
    [this.line, this.waiting] = [null, null];
    if (this.native && line?.isOut) this.native.stop().catch(console.error);
    this.silence();
  }

  private begin(line: Line): void {
    if (!this.native && !supported()) return;
    clearTimeout(this.line?.timer);
    [this.line, this.waiting] = [line, null];
    line.timer = setTimeout(() => safely(() => this.start(line)), this.silence() ? AFTER_CANCEL_MS : 0);
  }

  private start(line: Line): void {
    const words = typeof line.words === 'string' ? line.words : line.words();
    if (!words) return this.end(line);
    line.isOut = true;
    // A phone call ends it without a word.
    this.giveUpLater(line, words);
    if (this.native) this.sayNatively(this.native, words, line);
    else this.speak(words, line);
  }

  private end(line: Line): void {
    clearTimeout(line.timer);
    if (this.line !== line) return;
    this.line = null;
    if (this.waiting) this.begin(this.waiting);
    line.over?.();
  }

  private giveUpLater(line: Line, words: string): void {
    clearTimeout(line.timer);
    line.timer = setTimeout(() => safely(() => this.end(line)), Math.max(GIVE_UP_AFTER_MS, words.length * LETTER_MS));
  }

  /** Cuts off what the browser is saying. The phone does that itself. True if there was something. */
  private silence(): boolean {
    const wasBusy = !this.native && isBusy();
    if (wasBusy) speechSynthesis.cancel();
    return wasBusy;
  }

  private sayNatively(native: Speaker, words: string, line: Line): void {
    native.say({ words, voice: this.chosen }).catch(console.error).then(() => safely(() => this.end(line)));
  }

  private speak(words: string, line: Line): void {
    const language = ownLanguage();
    const voice = pickVoice(speechSynthesis.getVoices(), language, this.chosen);
    const utterance = line.utterance = new SpeechSynthesisUtterance(words);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? (region(language) ? language : 'en-US');
    utterance.onstart = () => { if (this.line === line) this.giveUpLater(line, words); };
    utterance.onend = () => this.end(line);
    utterance.onerror = ({ error }) => {
      if (error === 'not-allowed') this.unlocked = false;
      this.end(line);
    };
    if (!accepted(utterance)) this.end(line);
  }
}

/** Speaks. False if the phone ignored it, which is all an iPhone browser does before the first tap: there's no error. */
function accepted(utterance: SpeechSynthesisUtterance): boolean {
  speechSynthesis.speak(utterance);
  return isBusy();
}

const supported = (): boolean => 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
const isBusy = (): boolean => supported() && (speechSynthesis.speaking || speechSynthesis.pending);
