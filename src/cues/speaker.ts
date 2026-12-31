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

/** What someone may have said. */
export interface PhoneHeard {
  /** The one given to `listen`. */
  id: number;
  /** Another number means that the text began anew. */
  part: number;
  /** All of the text so far, the best guess first. */
  guesses: readonly string[];
}

/**
 * The installed app's own way to speak and listen: SpeechPlugin in ios/App/App/MainViewController.swift. It has the natural
 * voices, which web pages aren't offered, and a microphone that doesn't make them crackle.
 */
export interface Speaker {
  /**
   * Says this instead of whatever is being said. `voice`: the id of the one they chose. If that's empty or gone, it's the best
   * one. `direct` is only for trying out what it does if the sound can't be worked out before it's played. `said` is false if
   * something else took its place, and `wait` is the time before it, in milliseconds.
   */
  say(line: { words: string; voice: string; direct?: boolean }): Promise<{ said: boolean; way?: 'rendered' | 'direct'; wait?: number }>;
  /** Ends after the word it's at. */
  stop(): Promise<void>;
  /** Works out now how these sound, so that they come at once later. */
  prepare(what: { lines: readonly string[]; voice: string }): Promise<void>;
  /** The English ones that apps can use, the best first. */
  voices(): Promise<{ voices: readonly PhoneVoice[] }>;
  /** Turns the microphone on. It's asked for the first time. The error's `code` is one of the Web Speech API. */
  listen(as: { id: number; language: string }): Promise<void>;
  /** Turns it off. */
  deafen(): Promise<void>;
  /** One was downloaded or deleted. */
  addListener(event: 'voices', tell: () => void): Promise<Listening>;
  addListener(event: 'heard', tell: (heard: PhoneHeard) => void): Promise<Listening>;
  /** It stopped listening by itself. */
  addListener(event: 'deaf', tell: (who: { id: number }) => void): Promise<Listening>;
}
interface Listening { remove(): Promise<void> }

let found: Speaker | null = null;
/** Null in a browser. */
export const speaker = (): Speaker | null => (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Speech') ? found ??= registerPlugin<Speaker>('Speech') : null);
