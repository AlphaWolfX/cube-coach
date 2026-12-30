import { safely } from './safely';
import { type Speaker, speaker } from './speaker';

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

interface Line {
  words: string;
  /** Called when it's over, said or not, but not if another line took its place. */
  over: (() => void) | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Kept, because browsers drop the end event of a line nothing refers to. */
  utterance: SpeechSynthesisUtterance | null;
}

/** Says one short line at a time. Nothing waits its turn: a line is said now or not at all. */
export class Voice {
  private line: Line | null = null;
  private unlocked = false;
  /** The installed app speaks by itself, everything else through the browser. */
  private readonly native = speaker();

  /** Whether the phone has voices. The list can be empty at first, so asking also makes it load. */
  get ready(): boolean { return !!this.native || supported() && speechSynthesis.getVoices().length > 0; }

  /** iPhone browsers only allow speech once some has started in a real tap, so call this in every one. */
  unlock(): void {
    if (this.native || this.unlocked || !supported() || this.line) return;
    const silence = new SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    silence.onerror = ({ error }) => { if (error === 'not-allowed') this.unlocked = false; };
    this.unlocked = accepted(silence);
    speechSynthesis.getVoices();
  }

  /** Replaces whatever is being said. */
  say(words: string, over?: () => void): void {
    if (this.native) return this.sayNatively(this.native, words, over);
    if (!supported()) return;
    const wait = this.stop() ? AFTER_CANCEL_MS : 0;
    const line: Line = { words, over, timer: undefined, utterance: null };
    line.timer = setTimeout(() => safely(() => this.speak(line)), wait);
    this.line = line;
  }

  /** Stops talking. True if something was being said. */
  stop(): boolean {
    clearTimeout(this.line?.timer);
    if (this.native) {
      const talking = !!this.line;
      this.line = null;
      if (talking) this.native.stop().catch(console.error);
      return talking;
    }
    this.line = null;
    const talking = supported() && (speechSynthesis.speaking || speechSynthesis.pending);
    if (talking) speechSynthesis.cancel();
    return talking;
  }

  private sayNatively(native: Speaker, words: string, over?: () => void): void {
    const line: Line = { words, over, timer: undefined, utterance: null };
    this.line = line;
    const done = () => safely(() => {
      clearTimeout(line.timer);
      if (this.line !== line) return;
      this.line = null;
      line.over?.();
    });
    // A phone call ends it without a word.
    line.timer = setTimeout(done, GIVE_UP_AFTER_MS);
    native.say({ words }).catch(console.error).then(done);
  }

  private speak(line: Line): void {
    const language = globalThis.navigator?.language ?? 'en-US';
    const voice = pickVoice(speechSynthesis.getVoices(), language);
    const utterance = new SpeechSynthesisUtterance(line.words);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? (region(language) ? language : 'en-US');
    const giveUp = () => safely(() => {
      if (this.line !== line) return;
      this.stop();
      line.over?.();
    });
    const within = (ms: number) => {
      clearTimeout(line.timer);
      line.timer = setTimeout(giveUp, ms);
    };
    utterance.onstart = () => {
      if (this.line === line) within(GIVE_UP_AFTER_MS);
    };
    utterance.onend = () => {
      if (this.line !== line) return;
      clearTimeout(line.timer);
      this.line = null;
      line.over?.();
    };
    utterance.onerror = ({ error }) => {
      if (error === 'not-allowed') this.unlocked = false;
      giveUp();
    };
    line.utterance = utterance;
    within(GIVE_UP_AFTER_MS);
    if (!accepted(utterance)) giveUp();
  }
}

/** Speaks. False if the phone ignored it, which is all an iPhone browser does before the first tap: there's no error. */
function accepted(utterance: SpeechSynthesisUtterance): boolean {
  speechSynthesis.speak(utterance);
  return speechSynthesis.speaking || speechSynthesis.pending;
}

const supported = (): boolean => 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
