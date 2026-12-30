import { Capacitor, registerPlugin } from '@capacitor/core';

/** A voice as the phone describes it. */
export interface PhoneVoice {
  id: string;
  name: string;
  /** Such as "en-GB". */
  language: string;
  /** 3 is premium and 2 enhanced, and both were downloaded. Below that it comes with every phone. */
  grade: number;
}

/** The installed app's own way to speak: SpeechPlugin in ios/App/App/MainViewController.swift. It has the natural voices, which web pages aren't offered. */
export interface Speaker {
  /** Says this instead of whatever is being said. `voice`: the id of the one they chose. If that's empty or gone, it's the best one. `said` is false if something else took its place. */
  say(line: { words: string; voice: string }): Promise<{ said: boolean }>;
  /** Ends after the word it's at. */
  stop(): Promise<void>;
  /** The English ones that apps can use, the best first. */
  voices(): Promise<{ voices: readonly PhoneVoice[] }>;
  /** One was downloaded or deleted. */
  addListener(event: 'voices', tell: () => void): Promise<{ remove(): Promise<void> }>;
}

let found: Speaker | null = null;
/** Null in a browser. */
export const speaker = (): Speaker | null => (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Speech') ? found ??= registerPlugin<Speaker>('Speech') : null);
