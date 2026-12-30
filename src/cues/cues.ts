import { type Guide, InspectionCalls, ScrambleCalls } from './calls';
import { type Command, CubeControl, type ReportedTurn } from './control';
import { Player } from './player';
import { safely } from './safely';
import { CUE_SETTINGS, type CueSettings } from './settings';
import { type SoundName, SOUNDS, soundLength } from './sounds';
import type { Quat } from './tip';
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
 * heard: the cube gave a command. Played for you.
 * tap: a button was pressed. Only felt.
 * explain: only says the words.
 */
export type Cue = Exclude<SoundName, 'metronome'> | 'start' | 'tap' | 'explain';

/** When two lines meet, the higher one is said. Cues that aren't here never speak. */
const PRIORITY: Partial<Record<Cue, number>> = {
  'inspection-8': 4, 'inspection-12': 4, 'drill-wrong': 3, explain: 3, solved: 2, best: 2, scrambled: 2, 'drill-right': 2, step: 1,
};
const INSPECTION_WORDS: Partial<Record<Cue, string>> = {
  'inspection-8': '8 seconds.', 'inspection-12': '12 seconds.',
};

type Commands = Partial<Record<Command, () => void>>;

/**
 * Sound, vibration, voice and control by the cube, behind a few calls that return
 * at once and never fail. Make one for the whole app, and give it everything the cube reports.
 */
export class Cues {
  private readonly player = new Player();
  private readonly voice = new Voice();
  private readonly control = new CubeControl();
  private readonly scramble = new ScrambleCalls();
  private readonly countdown = new InspectionCalls();
  private commands: Commands = {};
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** A wrong turn that may turn out to be the start of a command. */
  private maybeWrong = false;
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
    if (!settings.control) this.closeControl();
    this.wake();
  }

  /** The one call for anything that happens. With voice on, `words` are said if they're short and contain no turns. */
  cue(cue: Cue, words?: string): void {
    if (cue === 'start' || cue === 'scrambled') this.closeControl();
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

  /** Call whenever a scramble or its guide may have changed. Works out the cue itself. */
  follow(guide: Guide): void {
    const call = this.scramble.next(guide);
    if (call === 'turn-wrong' && this.control.isOpen) {
      this.maybeWrong = true;
      this.wait();
    } else if (call) this.cue(call);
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

  /**
   * Lets the cube give these commands. Call it when a finished solve, drill or lesson step appears,
   * with the cube's state. It closes by itself after next or again, once the cube is scrambled and when a solve
   * starts. After more it stays open, because the same thing is still on screen. Until they've switched it on,
   * it only listens to someone who's `learning` it.
   */
  openControl(state: string, commands: Commands, { learning = false } = {}): void {
    if (!this.current.control && !learning) return;
    this.commands = commands;
    this.control.open(state, performance.now(), Object.keys(commands) as Command[]);
    this.wait();
  }

  closeControl(): void {
    this.control.close();
    this.wait();
  }

  cubeState(state: string): void {
    this.control.correct(state);
    this.wait();
  }

  cubeTurn(turn: ReportedTurn): void {
    if (!this.control.isOpen) return;
    safely(() => this.control.turn(turn, performance.now()));
    this.wait();
  }

  cubeTilt(q: Quat): void {
    if (!this.control.isOpen) return;
    this.control.tilt(q, performance.now());
    if (this.control.dueAt !== null) this.wait();
  }

  cubeGone(): void {
    this.maybeWrong = false;
    this.closeControl();
    this.hush();
  }

  /** Stops sound and speech at once and saves battery. The next cue plays as usual. */
  hush(): void {
    safely(() => {
      this.voice.stop();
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

  /** Comes back when the control may know more, or when a wrong turn has waited long enough for its sound. */
  private wait(): void {
    clearTimeout(this.timer);
    const due = Math.min(this.control.dueAt ?? Infinity, this.maybeWrong ? this.control.doubtUntil : Infinity);
    if (due < Infinity) this.timer = setTimeout(() => this.decide(), Math.max(0, due - performance.now()));
  }

  private decide(): void {
    const now = performance.now();
    const command = this.control.check(now);
    if (command) {
      this.maybeWrong = false;
      this.cue('heard');
      this.commands[command]?.();
    } else if (this.maybeWrong && now >= this.control.doubtUntil) {
      this.maybeWrong = false;
      if (this.scramble.astray) this.cue('turn-wrong');
    }
    this.wait();
  }
}
