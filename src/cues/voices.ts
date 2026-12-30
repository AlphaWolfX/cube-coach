import { type PhoneVoice, speaker } from './speaker';

/** A voice someone can choose. */
export interface OfferedVoice {
  id: string;
  name: string;
  /** What tells it from the others, such as "Premium, British". */
  about: string;
  /** Not one of the natural ones. */
  isPlain: boolean;
}

/** The most natural voice that comes with every iPhone, for each kind of English. */
const PREFERRED: Record<string, string> = {
  US: 'Samantha', GB: 'Daniel', AU: 'Karen', IE: 'Moira', IN: 'Rishi', ZA: 'Tessa',
};
const FROM: Record<string, string> = {
  US: 'American', GB: 'British', AU: 'Australian', IE: 'Irish', IN: 'Indian', ZA: 'South African', CA: 'Canadian', NZ: 'New Zealand',
};
const GRADES: Record<number, string> = { 2: 'Enhanced', 3: 'Premium' };
/** Joke voices and very robotic ones that come with Apple devices, as listed by github.com/readium/speech. */
const AVOID = new Set((
  'Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Good News,Jester,Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox,'
  + 'Fred,Junior,Kathy,Ralph,Eddy,Flo,Grandma,Grandpa,Jacques,Reed,Rocko,Sandy,Shelley'
).split(','));

type VoiceInfo = Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'voiceURI' | 'localService'>;

export const region = (language: string): string => /^en[-_]([a-z]{2})/i.exec(language)?.[1].toUpperCase() ?? '';
/** Names can be followed by a quality or a place: "Samantha (Enhanced)", "Eddy (English (US))", "Microsoft Zira - English (United States)". */
const shortName = (name: string): string => name.replace(/\s*(\(| - ).*$/, '').replace(/^Microsoft /, '').replace(/ Online$/, '');
const naturalIn = (name: string): string => /premium|enhanced|natural/i.exec(name)?.[0].toLowerCase().replace(/^./, (first) => first.toUpperCase()) ?? '';
const listed = (...about: (string | false)[]): string => about.filter(Boolean).join(', ');

/** The English voices of a browser, the best first: in the phone's own accent, then American, then the others. */
function rankVoices<T extends VoiceInfo>(voices: readonly T[], language: string): T[] {
  const own = region(language) || 'US';
  const rank = (voice: T): number => {
    const from = region(voice.lang);
    // One that has to be fetched for every line comes late, and not at all without a connection.
    return (from === own ? 100 : from === 'US' ? 50 : 0)
      + (shortName(voice.name) === PREFERRED[from] ? 20 : 0) + (voice.localService ? 10 : 0) + (!naturalIn(voice.name) ? 0 : voice.localService ? 25 : 5);
  };
  return voices
    .filter((voice) => /^en\b/i.test(voice.lang.replace('_', '-')) && !AVOID.has(shortName(voice.name)) && !/eloquence|espeak/i.test(`${voice.voiceURI} ${voice.name}`))
    .sort((a, b) => rank(b) - rank(a));
}

/** The one they chose, or the best one if they didn't or it's gone. */
export function pickVoice<T extends VoiceInfo>(voices: readonly T[], language: string, chosen = ''): T | null {
  const usable = rankVoices(voices, language);
  return usable.find(({ voiceURI }) => voiceURI === chosen) ?? usable[0] ?? null;
}

export const ownLanguage = (): string => globalThis.navigator?.language ?? 'en-US';

const ofPhone = ({ id, name, language, grade }: PhoneVoice): OfferedVoice =>
  ({ id, name: shortName(name), about: listed(GRADES[grade] ?? '', FROM[region(language)] ?? ''), isPlain: !(grade in GRADES) });
const ofBrowser = ({ voiceURI, name, lang, localService }: VoiceInfo): OfferedVoice =>
  ({ id: voiceURI, name: shortName(name), about: listed(naturalIn(name), FROM[region(lang)] ?? '', !localService && 'needs a connection'), isPlain: !naturalIn(name) });

/** The English voices this device lets the app use, the best first. */
async function offeredVoices(): Promise<OfferedVoice[]> {
  const phone = speaker();
  if (phone) return (await phone.voices()).voices.map(ofPhone);
  return 'speechSynthesis' in globalThis ? rankVoices(speechSynthesis.getVoices(), ownLanguage()).map(ofBrowser) : [];
}

/** Tells which voices there are, now and whenever that may have changed: they come back from the phone's settings with a new one. Returns what ends it. */
export function watchVoices(tell: (voices: readonly OfferedVoice[]) => void): () => void {
  const over = new AbortController();
  const { signal } = over;
  const look = () => {
    if (document.hidden) return;
    offeredVoices().then((voices) => { if (!signal.aborted) tell(voices); }).catch(console.error);
  };
  look();
  document.addEventListener('visibilitychange', look, { signal });
  const phone = speaker();
  if (phone) {
    const listener = phone.addListener('voices', look);
    listener.catch(console.error);
    signal.addEventListener('abort', () => void listener.then((it) => it.remove()).catch(() => {}));
  } else if ('speechSynthesis' in globalThis) {
    // Browsers have none at first. Not all of them can tell about it.
    speechSynthesis.addEventListener?.('voiceschanged', look, { signal });
  }
  return () => over.abort();
}

/** The one it speaks with. */
export const voiceInUse = (voices: readonly OfferedVoice[], chosen: string): OfferedVoice | undefined => voices.find(({ id }) => id === chosen) ?? voices[0];
