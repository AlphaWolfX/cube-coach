import { Ear } from './ear';
import { type Guide, InspectionCalls, ScrambleCalls } from './calls';
import { Player } from './player';
import { safely } from './safely';
import { CUE_SETTINGS, type CueSettings } from './settings';
import { type SoundName, SOUNDS, soundLength } from './sounds';
import { vibrate } from './touch';
import { Voice, speakable } from './voice';

/**
 * What just happened.
 *
 * turn-right, turn-wrong, scrambled: following a scramble. Use `follow` instead of calling these.
 * inspection-8, inspection-12: use `inspection` instead of calling these.
 * start: the first turn of a solve. Silent, and stops anything being said.
 * solved, best: a solve ended; `best` if it's a new record, once there are 5 solves to beat.
 * drill-right, drill-wrong, step: a practice attempt, or one step of a lesson. Never during a timed solve.
 * tap: a button was pressed. Only felt.
 * explain: only says the words.
 */
export type Cue = Exclude<SoundName, 'metronome'> | 'start' | 'tap' | 'explain';

/** When two lines meet, the higher one is said. Cues that aren't here never speak. */
const PRIORITY: Partial<Record<Cue, number>> = {
  'inspection-8': 4, 'inspection-12': 4, 'drill-wrong': 3, explain: 3, solved: 2, best: 2, scrambled: 2, 'drill-right': 2, step: 1,
};
/** Someone who's being walked through something waits for the next words. */
const TALK = 5;
const INSPECTION_WORDS: Partial<Record<Cue, string>> = {
  'inspection-8': '8 seconds.', 'inspection-12': '12 seconds.',
};

/**
 * Sound, vibration and voice, behind a few calls that return at once and never fail. Make one for the whole app.
 */
export class Cues {
  private readonly player = new Player();
  private readonly voice = new Voice();
  private readonly ear = new Ear();
  private readonly scramble = new ScrambleCalls();
  private readonly countdown = new InspectionCalls();
  /** Words wait for this, so that sound and voice never overlap. */
  private soundEnds = 0;
  private current: CueSettings;

  constructor(settings: CueSettings = CUE_SETTINGS) {
    this.current = { ...settings };
    if (typeof document === 'undefined') return;
    // iPhones only turn sound on inside a tap, and turn it off again after a phone call. So every tap counts.
    for (const tap of ['pointerup', 'touchend', 'click', 'keydown']) {
      document.addEventListener(tap, () => this.wake(), { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.hush();
      else if (this.current.sound) safely(() => this.player.wake());
    });
  }

  get settings(): CueSettings { return { ...this.current }; }

  /** Set this inside the tap that changes a setting: that's what allows sound and speech to start. */
  set settings(settings: CueSettings) {
    this.current = { ...settings };
    if (!settings.sound) safely(() => this.player.rest());
    if (!settings.voice) safely(() => this.voice.stop());
    if (!settings.voice || !settings.listen) this.ear.stop();
    this.wake();
  }

  /** The one call for anything that happens. With voice on, `words` are said if they're short and contain no turns. */
  cue(cue: Cue, words?: string): void {
    safely(() => {
      if (cue === 'start') {
        this.voice.stop();
        return;
      }
      if (this.current.touch) vibrate(cue);
      const line = this.current.voice ? speakable(words ?? INSPECTION_WORDS[cue] ?? '') : null;
      // Spoken inspection calls replace the sound. Other words follow it.
      const instead = line !== null && cue in INSPECTION_WORDS && this.voice.ready;
      if (!instead) this.sound(cue);
      if (line === null || (cue in INSPECTION_WORDS && !instead)) return;
      const priority = PRIORITY[cue];
      const wait = this.soundEnds - performance.now();
      if (priority) this.voice.say(line, priority, wait, instead ? () => this.sound(cue) : undefined);
    });
  }

  /** Says exactly this, turns too, so it has to be written for the ear. Without words it stops talking. `over`: it's quiet again, or it always was. */
  talk(words: string, over?: () => void): void {
    safely(() => {
      if (!words) this.voice.stop();
      else if (this.current.voice && this.voice.ready) this.voice.say(words, TALK, this.soundEnds - performance.now(), undefined, over);
      else over?.();
    });
  }

  /** Whether this phone or browser may be able to listen. Only trying shows whether it's allowed to. */
  get canListen(): boolean { return Ear.exists; }
  /** Asks for the microphone. Call it in a tap. */
  askToListen(): Promise<boolean> { return this.ear.ask(); }
  /** Waits for someone to say "help", once. Null stops listening. */
  listen(heard: (() => void) | null): void {
    if (heard && this.current.voice && this.current.listen) this.ear.listen(heard);
    else this.ear.stop();
  }

  /** Call whenever a scramble or its guide may have changed. Works out the cue itself. */
  follow(guide: Guide): void {
    const call = this.scramble.next(guide);
    if (call) this.cue(call);
  }

  /** Call as often as the countdown is drawn, with the milliseconds left, or null without one. */
  inspection(left: number | null): void {
    const call = this.countdown.next(left);
    if (call) this.cue(call);
  }

  /** Beats a minute, or null to stop. It also stops when the app is hidden or the cube goes. */
  metronome(bpm: number | null): void {
    safely(() => this.player.metronome(this.current.sound ? bpm : null));
  }

  /** Stops sound and speech at once and saves battery. The next cue plays as usual. */
  hush(): void {
    safely(() => {
      this.voice.stop();
      this.ear.stop();
      this.player.rest();
      this.soundEnds = 0;
    });
  }

  private wake(): void {
    safely(() => {
      if (this.current.sound) this.player.wake();
      if (this.current.voice) this.voice.unlock();
    });
  }

  private sound(cue: Cue): void {
    if (!this.current.sound || !(cue in SOUNDS)) return;
    this.player.play(cue as SoundName);
    this.soundEnds = performance.now() + soundLength(cue as SoundName);
  }
}
