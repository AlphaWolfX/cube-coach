import { InspectionCalls } from './calls';
import { Ear, type Word } from './ear';
import { Metronome } from './metronome';
import { safely } from './safely';
import { CUE_SETTINGS, type CueSettings } from './settings';
import { speaker } from './speaker';
import { type Felt, vibrate } from './touch';
import { Voice } from './voice';

/**
 * Voice, vibration, listening and the beat of a metronome, behind a few calls that return at once and never fail.
 * Make one for the whole app. Nothing else makes a sound: whoever turns a cube well shouldn't hear about every turn.
 */
export class Cues {
  private readonly beat = new Metronome();
  private readonly voice = new Voice();
  private readonly ear = new Ear();
  private readonly countdown = new InspectionCalls();
  private current: CueSettings;

  constructor(settings: CueSettings = CUE_SETTINGS) {
    this.current = { ...settings };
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
    if (!settings.voice) safely(() => this.voice.stop());
    if (!settings.voice || !settings.listen) this.ear.stop();
    this.wake();
  }

  /** Something to feel, in the installed app. */
  feel(what: Felt): void { if (this.current.touch) safely(() => vibrate(what)); }

  /** Says exactly this, so it has to be written for the ear. Without words it stops talking. `over`: it's quiet again, or it always was. */
  talk(words: string, over?: () => void): void {
    safely(() => {
      if (!words) this.voice.stop();
      else if (this.current.voice && this.voice.ready) this.voice.say(words, over);
      else over?.();
    });
  }

  /** Whether it speaks with a natural voice. Null in a browser, where nobody can change that. */
  async speaksNaturally(): Promise<boolean | null> {
    return await speaker()?.voice().then(({ natural }) => natural).catch(() => null) ?? null;
  }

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
    if (call) this.talk(call);
  }

  /** Beats a minute, or null to stop. It also stops when the app is hidden or the cube goes. */
  metronome(bpm: number | null): void {
    safely(() => (bpm ? this.beat.start(bpm) : this.beat.stop()));
  }

  /** Stops everything at once and saves battery. */
  hush(): void {
    safely(() => {
      this.voice.stop();
      this.ear.stop();
      this.beat.stop();
    });
  }

  private wake(): void {
    safely(() => {
      this.beat.wake();
      if (this.current.voice) this.voice.unlock();
    });
  }
}
