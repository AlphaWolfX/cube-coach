import { Capacitor, registerPlugin } from '@capacitor/core';

/** The installed app's own way to speak: SpeechPlugin in ios/App/App/MainViewController.swift. It has the natural voices, which web pages aren't offered. */
export interface Speaker {
  /** Says this instead of whatever is being said. `said` is false if something else took its place. */
  say(line: { words: string }): Promise<{ said: boolean }>;
  stop(): Promise<void>;
  /** The voice it would use now. */
  voice(): Promise<{ name: string; /** One that was downloaded, and not the plain one that comes with every phone. */ natural: boolean }>;
}

let found: Speaker | null = null;
/** Null in a browser. */
export const speaker = (): Speaker | null => (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Speech') ? found ??= registerPlugin<Speaker>('Speech') : null);
