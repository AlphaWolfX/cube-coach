import { safely } from './safely';

/** The review's takeaways are one sentence of up to this many. */
const MOST_WORDS = 16;
/** Some phones lose a line that starts right after another was cut off. */
const AFTER_CANCEL_MS = 60;
/** A call that comes later than this would be wrong, so its sound is played instead. */
const BEGIN_WITHIN_MS = 500;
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

/** R', Uw2 or RUR'U', and any of their letters on its own. */
const A_TURN = /^(?=.$|.*[w2'’‘′ʹ])(?:[URFDLBMESurfdlbxyz]w?2?['’‘′ʹ]?)+$/;
/** Letters that name something instead: the F perm, a small L. But not the L move or the L side. */
const NAMES = /\bF2L\b|\b[A-Z][a-d]?[- ]perms?\b|\bL[- ]shape[sd]?\b|\b(?:an|the|small) L\b(?!['’‘′ʹ]|[- ](?:move|turn|side|layer|slice))/gi;

/**
 * What to say out loud, or null if the text only works on a screen.
 * Turns are never read out, and whole sentences are kept up to 16 words.
 */
export function speakable(text: string): string | null {
  if (text.replace(NAMES, ' ').split(/[^\p{L}\p{N}'’‘′ʹ]+/u).some((word) => A_TURN.test(word))) return null;
  let line = '';
  for (const sentence of text.match(/.+?(?:[.!?](?=\s|$)|$)/gs) ?? []) {
    const longer = `${line} ${sentence.trim()}`.trim();
    if (longer.split(/\s+/).length > MOST_WORDS) break;
    line = longer;
  }
  return line.replace(/\bOLL\b/g, 'O L L').replace(/\bPLL\b/g, 'P L L').replace(/\bF2L\b/g, 'F 2 L')
    .replace(/(\d) s\b/g, '$1 seconds') || null;
}

interface Line {
  words: string;
  priority: number;
  /** Called if it can't be said in time. */
  failed: (() => void) | undefined;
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

  /** Whether the phone has voices. The list can be empty at first, so asking also makes it load. */
  get ready(): boolean { return supported() && speechSynthesis.getVoices().length > 0; }

  /** iPhone browsers only allow speech once some has started in a real tap, so call this in every one. */
  unlock(): void {
    if (this.unlocked || !supported() || this.line) return;
    const silence = new SpeechSynthesisUtterance(' ');
    silence.volume = 0;
    silence.onerror = ({ error }) => { if (error === 'not-allowed') this.unlocked = false; };
    this.unlocked = accepted(silence);
    speechSynthesis.getVoices();
  }

  /** Replaces whatever is being said, unless that matters more. `failed` is called if it can't be said in time. */
  say(words: string, priority: number, delay = 0, failed?: () => void, over?: () => void): void {
    if (!supported() || (this.line && this.line.priority > priority)) return;
    const wait = Math.max(0, delay, this.stop() ? AFTER_CANCEL_MS : 0);
    const line: Line = { words, priority, failed, over, timer: undefined, utterance: null };
    line.timer = setTimeout(() => safely(() => this.speak(line)), wait);
    this.line = line;
  }

  /** Stops talking. True if something was being said. */
  stop(): boolean {
    clearTimeout(this.line?.timer);
    this.line = null;
    const talking = supported() && (speechSynthesis.speaking || speechSynthesis.pending);
    if (talking) speechSynthesis.cancel();
    return talking;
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
      line.failed?.();
      line.over?.();
    });
    const within = (ms: number) => {
      clearTimeout(line.timer);
      line.timer = setTimeout(giveUp, ms);
    };
    utterance.onstart = () => {
      if (this.line !== line) return;
      line.failed = undefined;
      within(GIVE_UP_AFTER_MS);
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
    within(line.failed ? BEGIN_WITHIN_MS : GIVE_UP_AFTER_MS);
    if (!accepted(utterance)) giveUp();
  }
}

/** Speaks. False if the phone ignored it, which is all an iPhone browser does before the first tap: there's no error. */
function accepted(utterance: SpeechSynthesisUtterance): boolean {
  speechSynthesis.speak(utterance);
  return speechSynthesis.speaking || speechSynthesis.pending;
}

const supported = (): boolean => 'speechSynthesis' in globalThis && 'SpeechSynthesisUtterance' in globalThis;
