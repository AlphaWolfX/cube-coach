import { safely } from './safely';

const MOST_WORDS = 12;
/** Some phones lose a line that starts right after another was cut off. */
const AFTER_CANCEL_MS = 60;
/** iPhones sometimes never say that a line has ended. */
const GIVE_UP_AFTER_MS = 10_000;

/** The most natural voice that comes with every iPhone, for each kind of English. */
const PREFERRED: Record<string, string> = {
  US: 'Samantha', GB: 'Daniel', AU: 'Karen', IE: 'Moira', IN: 'Rishi', ZA: 'Tessa',
};
/** Joke voices and very robotic ones that come with Apple devices, as listed by github.com/readium/speech. */
const AVOID = new Set((
  'Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Good News,Jester,Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox,'
  + 'Fred,Junior,Kathy,Ralph,Eddy,Flo,Grandma,Grandpa,Jacques,Reed,Rocko,Sandy,Shelley'
).split(','));

type VoiceInfo = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'voiceURI' | 'localService'>;

const region = (language: string): string => /^en[-_]([a-z]{2})/i.exec(language)?.[1].toUpperCase() ?? '';

/** An English voice in the phone's own accent if there is one, otherwise American. */
export function pickVoice<T extends VoiceInfo>(voices: readonly T[], language: string): T | null {
  // Names can be followed by a quality or a place: "Samantha (Enhanced)", "Eddy (English (US))".
  const name = (voice: T) => voice.name.replace(/\s*\(.*$/, '');
  const usable = voices.filter((voice) => /^en\b/i.test(voice.lang.replace('_', '-'))
    && !AVOID.has(name(voice)) && !/eloquence|espeak/i.test(`${voice.voiceURI} ${voice.name}`));
  for (const place of [region(language), 'US']) {
    const local = usable.filter((voice) => region(voice.lang) === place);
    const best = local.find((voice) => name(voice) === PREFERRED[place]) ?? local.find((voice) => voice.localService) ?? local[0];
    if (best) return best;
  }
  return usable[0] ?? null;
}

/** R', U2 and Rw2 can only be turns. A single plain letter can also be a name: the T perm, an L. */
const ONLY_A_TURN = /^[URFDLBMESurfdlbxyz](w?(2['’]?|['’])|w)$/;
const MAYBE_A_TURN = /^[URFDLBMESurfdlbxyz]$/;

/**
 * What to say out loud, or null if the text only works on a screen.
 * Turns are never read out, and whole sentences are kept up to 12 words.
 */
export function speakable(text: string): string | null {
  const words = text.replace(/[()[\],.;:!?]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.some((word, i) => ONLY_A_TURN.test(word) || (MAYBE_A_TURN.test(word) && MAYBE_A_TURN.test(words[i + 1] ?? '')))) return null;
  let line = '';
  for (const sentence of text.match(/.+?(?:[.!?](?=\s|$)|$)/gs) ?? []) {
    const longer = `${line} ${sentence.trim()}`.trim();
    if (longer.split(/\s+/).length > MOST_WORDS) break;
    line = longer;
  }
  return line.replace(/\bOLL\b/g, 'O L L').replace(/\bPLL\b/g, 'P L L').replace(/\bF2L\b/g, 'F 2 L') || null;
}

interface Line {
  words: string;
  priority: number;
  failed: () => void;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Kept, because browsers drop the end event of a line nothing refers to. */
  utterance: SpeechSynthesisUtterance | null;
}

/** Says one short line at a time. Nothing waits its turn: a line is said now or not at all. */
export class Voice {
  private line: Line | null = null;
  private unlocked = false;

  /** Whether the phone has voices. The list can be empty at first, so asking also makes it load. */
  get ready(): boolean { return supported() && speechSynthesis.getVoices().length > 0; }

  /** iPhones only allow speech after some has started in a real tap, so call this in one. */
  unlock(): void {
    if (this.unlocked || !supported() || this.line) return;
    const silence = new SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    silence.onerror = ({ error }) => { if (error === 'not-allowed') this.unlocked = false; };
    speechSynthesis.speak(silence);
    speechSynthesis.getVoices();
    this.unlocked = true;
  }

  /** Replaces whatever is being said, unless that matters more. `failed` is called if it can't be said. */
  say(words: string, priority: number, delay = 0, failed = () => {}): void {
    if (!supported() || (this.line && this.line.priority > priority)) return;
    const wait = Math.max(0, delay, this.stop() ? AFTER_CANCEL_MS : 0);
    const line: Line = { words, priority, failed, timer: undefined, utterance: null };
    line.timer = setTimeout(() => safely(() => this.speak(line)), wait);
    this.line = line;
  }

  /** Stops talking. True if something was being said. */
  stop(): boolean {
    const { line } = this;
    if (!line) return false;
    this.line = null;
    clearTimeout(line.timer);
    if (line.utterance) speechSynthesis.cancel();
    return line.utterance !== null;
  }

  private speak(line: Line): void {
    const language = globalThis.navigator?.language ?? 'en-US';
    const voice = pickVoice(speechSynthesis.getVoices(), language);
    const utterance = new SpeechSynthesisUtterance(line.words);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? (region(language) ? language : 'en-US');
    utterance.onend = () => { if (this.line === line) this.finish(line); };
    utterance.onerror = ({ error }) => {
      if (error === 'not-allowed') this.unlocked = false;
      if (this.line !== line) return;
      this.finish(line);
      line.failed();
    };
    line.utterance = utterance;
    line.timer = setTimeout(() => safely(() => this.stop()), GIVE_UP_AFTER_MS);
    speechSynthesis.speak(utterance);
  }

  private finish(line: Line): void {
    clearTimeout(line.timer);
    this.line = null;
  }
}

const supported = (): boolean => 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
