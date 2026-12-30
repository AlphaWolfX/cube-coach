import { Capacitor } from '@capacitor/core';
import { renderBeat } from './beat';
import { safely } from './safely';

const LOOK_AHEAD_S = 0.1;
const LOOK_EVERY_MS = 40;

/** Beats at an even speed with Web Audio. Where that's missing or refused, it stays silent. */
export class Metronome {
  private context: AudioContext | null = null;
  /** What audio was last told to be. Its own `state` only follows a moment later. */
  private on = false;
  /** It has come on once, so from now on it may without a tap. */
  private isAllowed = false;
  private sound: AudioBuffer | null = null;
  /** Beats that are playing or due. */
  private readonly playing = new Set<AudioBufferSourceNode>();
  private beat: { timer: ReturnType<typeof setTimeout>; interval: number; next: number } | null = null;

  /** Turns audio on. Browsers only allow the first time inside a real tap. */
  wake(): void {
    // Audio that's on uses battery even in silence, so once it's allowed, it only comes on for a beat.
    // The installed app may always, and one that's only open already makes the phone play in tiny pieces, which can crackle.
    if ((this.isAllowed || Capacitor.isNativePlatform()) && !this.beat) return;
    const context = this.open();
    if (!context || (this.on && context.state === 'running')) return;
    this.turnOn(context).then(() => { if (!this.beat) this.stop(); }).catch(() => {});
  }

  /** Beats a minute. */
  start(bpm: number): void {
    const context = this.open();
    if (!context) return;
    if (this.beat) clearInterval(this.beat.timer);
    if (!this.on || context.state !== 'running') this.turnOn(context).catch(() => {});
    const interval = 60 / Math.min(300, Math.max(20, bpm));
    // A new speed starts from the beat that was coming anyway.
    const next = this.beat?.next ?? context.currentTime + 0.05;
    this.beat = { interval, next, timer: setInterval(() => safely(() => this.addBeats(context)), LOOK_EVERY_MS) };
  }

  /** Silence, and no battery use until it starts again. */
  stop(): void {
    if (this.beat) clearInterval(this.beat.timer);
    this.beat = null;
    // Turning audio off only pauses these: they'd carry on at the next start.
    for (const source of this.playing) source.stop();
    this.playing.clear();
    if (this.on) this.context?.suspend().catch(() => {});
    this.on = false;
  }

  private async turnOn(context: AudioContext): Promise<void> {
    this.on = true;
    await context.resume();
    this.isAllowed = true;
    // Told to stop while it was still coming on.
    if (!this.on) await context.suspend();
  }

  private open(): AudioContext | null {
    if (this.context && this.context.state !== 'closed') return this.context;
    if (!('AudioContext' in globalThis)) return null;
    // Ambient sound mixes with music and obeys the silent switch.
    const session = (globalThis.navigator as { audioSession?: { type: string } } | undefined)?.audioSession;
    if (session) session.type = 'ambient';
    this.context = new AudioContext();
    this.on = this.isAllowed = false;
    this.sound = null;
    this.playing.clear();
    return this.context;
  }

  private addBeats(context: AudioContext): void {
    const { beat } = this;
    if (!beat || !this.on || context.state !== 'running') return;
    // After a stall, carry on in time instead of catching up.
    const missed = Math.ceil((context.currentTime - beat.next) / beat.interval);
    if (missed > 0) beat.next += missed * beat.interval;
    for (; beat.next < context.currentTime + LOOK_AHEAD_S; beat.next += beat.interval) this.play(context, beat.next);
  }

  private play(context: AudioContext, when: number): void {
    if (!this.sound) {
      const samples = renderBeat(context.sampleRate);
      this.sound = context.createBuffer(1, samples.length, context.sampleRate);
      this.sound.copyToChannel(samples, 0);
    }
    const source = context.createBufferSource();
    source.buffer = this.sound;
    source.connect(context.destination);
    source.onended = () => this.playing.delete(source);
    source.start(when);
    this.playing.add(source);
  }
}
