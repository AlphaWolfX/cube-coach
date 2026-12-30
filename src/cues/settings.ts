export interface CueSettings {
  /** Vibration, in the installed app. */
  touch: boolean;
  /** Answers whoever asks out loud in a solve, and calls out the seconds of an inspection. */
  voice: boolean;
  /** Listens for "help" and "hint" during a solve. Only with the voice on. */
  listen: boolean;
}

export const CUE_SETTINGS: Readonly<CueSettings> = { touch: true, voice: true, listen: false };

/** Whatever was saved, with anything missing or unreadable set to its usual value. */
export function readCueSettings(saved: unknown): CueSettings {
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>;
  const read = (name: keyof CueSettings) => (typeof from[name] === 'boolean' ? from[name] : CUE_SETTINGS[name]);
  return { touch: read('touch'), voice: read('voice'), listen: read('listen') };
}
