import { InspectionCalls } from './calls';
import { Ear, type Word } from './ear';
import { safely } from './safely';
import { CUE_SETTINGS, type CueSettings } from './settings';
import { type Felt, vibrate } from './touch';
import { Voice, type Words } from './voice';

/**
 * Voice, vibration and listening, behind a few calls that return at once and never fail.
 * Make one for the whole app. Only the voice makes a sound: whoever turns a cube well shouldn't hear about every turn,
 * and a pace to turn at is something to see.
 */
export class Cues {
  private readonly voice = new Voice();
  private readonly ear = new Ear();
  private readonly countdown = new InspectionCalls();
  private current: CueSettings;

  constructor(settings: CueSettings = CUE_SETTINGS) {
    this.current = { ...settings };
    this.voice.chosen = settings.speaksWith;
    if (typeof document === 'undefined') return;
    // iPhones only turn sound on inside a tap, and turn it off again after a phone call. So every tap counts.
    for (const tap of ['pointerup', 'touchend', 'click', 'keydown']) {
      document.addEventListener(tap, () => this.wake(), { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.hush(); });
  }

  get settings(): CueSettings { return { ...this.current }; }

  /** Set this inside the tap that changes a setting: that's what allows speech to start. */
  set settings(settings: CueSettings) {
    this.current = { ...settings };
    this.voice.chosen = settings.speaksWith;
    if (!settings.voice) safely(() => this.voice.stop());
    if (!settings.voice || !settings.listen) this.ear.stop();
    this.wake();
  }

  /** Something to feel, in the installed app. */
  feel(what: Felt): void { if (this.current.touch) safely(() => vibrate(what)); }

  /**
   * Says exactly this, so it has to be written for the ear. A line that's being said isn't cut off for it: only the
   * newest one waits for that to end. Give a function if it may not be right any more by then: it's asked at that moment.
   * '' stops talking at once. That's for whoever asks for silence, not for whoever turns: see `finish`.
   * `over`: it's quiet again, or it always was.
   */
  talk(words: Words, over?: () => void): void {
    safely(() => {
      if (!words) this.voice.stop();
      else if (this.speaks) this.voice.say(words, over);
      else over?.();
    });
  }

  /** Says what can't wait, instead of whatever is being said. */
  interrupt(words: string): void { safely(() => { if (this.speaks) this.voice.interrupt(words); }); }

  /** They've gone on to something else. A line that's being said still ends as it should, and nothing follows. */
  finish(): void { safely(() => this.voice.finish()); }

  get isTalking(): boolean { return this.voice.isTalking; }
  private get speaks(): boolean { return this.current.voice && this.voice.ready; }

  /** Whether this phone or browser may be able to listen. Only trying shows whether it's allowed to. */
  get canListen(): boolean { return Ear.exists; }
  /** Asks for the microphone. Call it in a tap. */
  askToListen(): Promise<boolean> { return this.ear.ask(); }
  /** Tells whenever someone says "help" or "hint". Null stops listening. Leave it on in between: phones may make a sound each time. */
  listen(heard: ((word: Word) => void) | null): void {
    if (heard && this.current.voice && this.current.listen) this.ear.listen(heard);
    else this.ear.stop();
  }

  /** Call as often as the countdown is drawn, with the milliseconds left, or null without one. */
  inspection(left: number | null): void {
    const call = this.countdown.next(left);
    if (call) this.interrupt(call);
  }

  /** Stops everything at once and saves battery. */
  hush(): void {
    safely(() => {
      this.voice.stop();
      this.ear.stop();
    });
  }

  private wake(): void {
    safely(() => { if (this.current.voice) this.voice.unlock(); });
  }
}
