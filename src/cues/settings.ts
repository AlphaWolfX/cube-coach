export interface CueSettings {
  /** Vibration, in the installed app. */
  touch: boolean;
  /** Answers whoever asks out loud in a solve, calls out the seconds of an inspection, and listens for "help" and "hint" wherever that's allowed. */
  voice: boolean;
  /** Which one it speaks with, by its id. Empty for the best there is, and so is one that isn't there any more. */
  speaksWith: string;
  /** The microphone was allowed. Nobody switches this by itself: it comes with the voice. */
  listen: boolean;
}

export const CUE_SETTINGS: Readonly<CueSettings> = { touch: true, voice: true, speaksWith: '', listen: false };

/** Whatever was saved, with anything missing or unreadable set to its usual value. */
export function readCueSettings(saved: unknown): CueSettings {
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>;
  const read = (name: 'touch' | 'voice' | 'listen') => (typeof from[name] === 'boolean' ? from[name] : CUE_SETTINGS[name]);
  return { touch: read('touch'), voice: read('voice'), speaksWith: typeof from.speaksWith === 'string' ? from.speaksWith : '', listen: read('listen') };
}
