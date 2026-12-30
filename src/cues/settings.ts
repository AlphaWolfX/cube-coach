export interface CueSettings {
  sound: boolean;
  /** Vibration, in the installed app. */
  touch: boolean;
  /** Short spoken cues. */
  voice: boolean;
  /** Next, again and more by turning or tipping the cube. Off until they've tried it, or it would only surprise them. */
  control: boolean;
}

export const CUE_SETTINGS: Readonly<CueSettings> = { sound: true, touch: true, voice: false, control: false };

/** Whatever was saved, with anything missing or unreadable set to its usual value. */
export function readCueSettings(saved: unknown): CueSettings {
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>;
  const read = (name: keyof CueSettings) => (typeof from[name] === 'boolean' ? from[name] : CUE_SETTINGS[name]);
  return { sound: read('sound'), touch: read('touch'), voice: read('voice'), control: read('control') };
}
