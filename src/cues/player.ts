import { safely } from './safely';
import { type SoundName, SOUNDS, fromDecibels, renderSound } from './sounds';

/** A sound later than this is worse than none... */
const PATIENCE_MS = 150;
/** ...except for these, which still help a little late. */
const WORTH_WAITING: Partial<Record<SoundName, number>> = {
  'inspection-8': 400, 'inspection-12': 400, solved: 400, best: 400,
};
/** Audio that's on uses battery even in silence. */
const SLEEP_AFTER_MS = 3 * 60_000;
const LOOK_AHEAD_S = 0.1;
const LOOK_EVERY_MS = 40;

type Timer = ReturnType<typeof setTimeout>;

/** Plays the sounds with Web Audio. Where that's missing or refused, it stays silent. */
export class Player {
  private context: AudioContext | null = null;
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private sleep: Timer | undefined;
  private beat: { timer: Timer; interval: number; next: number } | null = null;

  /** Turns audio on. Browsers only allow the first time inside a real tap. */
  wake(): void {
    const context = this.open();
    if (!context) return;
    if (context.state !== 'running') context.resume().catch(() => {});
    this.stayAwake();
  }

  play(name: SoundName): void {
    const context = this.open();
    if (!context) return;
    this.stayAwake();
    if (context.state === 'running') {
      this.start(context, name);
      return;
    }
    const asked = performance.now();
    context.resume().then(() => {
      if (performance.now() - asked <= (WORTH_WAITING[name] ?? PATIENCE_MS)) this.start(context, name);
    }).catch(() => {});
  }

  /** Beats a minute, or null to stop. */
  metronome(bpm: number | null): void {
    if (this.beat) clearInterval(this.beat.timer);
    const context = bpm ? this.open() : null;
    if (!context || !bpm) {
      this.beat = null;
      return;
    }
    if (context.state !== 'running') context.resume().catch(() => {});
    const interval = 60 / Math.min(300, Math.max(20, bpm));
    // A new speed starts from the beat that was coming anyway.
    const next = this.beat?.next ?? context.currentTime + 0.05;
    const beat = { interval, next, timer: setInterval(() => safely(() => this.addBeats(context)), LOOK_EVERY_MS) };
    this.beat = beat;
    this.stayAwake();
  }

  /** Silence, and no battery use until the next sound. */
  rest(): void {
    this.metronome(null);
    clearTimeout(this.sleep);
    if (this.context?.state === 'running') this.context.suspend().catch(() => {});
  }

  private open(): AudioContext | null {
    if (this.context && this.context.state !== 'closed') return this.context;
    if (!('AudioContext' in globalThis)) return null;
    // Ambient sound mixes with music and obeys the silent switch.
    const session = (globalThis.navigator as { audioSession?: { type: string } } | undefined)?.audioSession;
    if (session) session.type = 'ambient';
    this.context = new AudioContext();
    this.buffers.clear();
    this.prepare(this.context, Object.keys(SOUNDS) as SoundName[]);
    return this.context;
  }

  /** Makes the sounds one at a time, so that nothing on screen stutters. */
  private prepare(context: AudioContext, [name, ...rest]: SoundName[]): void {
    if (!name) return;
    setTimeout(() => safely(() => {
      if (context !== this.context) return;
      this.buffer(context, name);
      this.prepare(context, rest);
    }));
  }

  private buffer(context: AudioContext, name: SoundName): AudioBuffer {
    let buffer = this.buffers.get(name);
    if (!buffer) {
      const samples = renderSound(name, context.sampleRate);
      buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.buffers.set(name, buffer);
    }
    return buffer;
  }

  private start(context: AudioContext, name: SoundName, when = 0): void {
    const source = context.createBufferSource();
    source.buffer = this.buffer(context, name);
    if (name === 'turn-right') {
      // Heard twenty times in a row, so no two are quite alike, as on a real cube.
      const vary = () => Math.random() * 2 - 1;
      source.playbackRate.value = 1 + 0.03 * vary();
      const gain = context.createGain();
      gain.gain.value = fromDecibels(1.5 * vary());
      source.connect(gain).connect(context.destination);
    } else source.connect(context.destination);
    source.start(when);
  }

  private addBeats(context: AudioContext): void {
    const { beat } = this;
    if (!beat || context.state !== 'running') return;
    // After a stall, carry on in time instead of catching up.
    const missed = Math.ceil((context.currentTime - beat.next) / beat.interval);
    if (missed > 0) beat.next += missed * beat.interval;
    for (; beat.next < context.currentTime + LOOK_AHEAD_S; beat.next += beat.interval) {
      this.start(context, 'metronome', beat.next);
    }
  }

  private stayAwake(): void {
    clearTimeout(this.sleep);
    this.sleep = setTimeout(() => (this.beat ? this.stayAwake() : this.rest()), SLEEP_AFTER_MS);
  }
}
