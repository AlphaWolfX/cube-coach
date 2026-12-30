import './SpeedSlider.css';
import type { Signal } from '@preact/signals';
import { useRef } from 'preact/hooks';

/** From very slow to twice as fast, in tenths. */
export const SPEEDS = { slowest: 0.1, fastest: 2 } as const;
const tenth = (speed: number) => Math.round(Math.min(SPEEDS.fastest, Math.max(SPEEDS.slowest, speed)) * 10) / 10;

/** The speed this far along the slider, from 0 to 1, and back. */
export const speedAt = (share: number): number => tenth(SPEEDS.slowest + share * (SPEEDS.fastest - SPEEDS.slowest));
export const shareOf = (speed: number): number => (speed - SPEEDS.slowest) / (SPEEDS.fastest - SPEEDS.slowest);
/** A kept speed, if that's what it is. */
export const readSpeed = (saved: unknown): number => (typeof saved === 'number' && saved > 0 ? tenth(saved) : 1);

/** Where a key takes it, or null for any other key. */
export function speedAfter(speed: number, key: string): number | null {
  const by = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -0.5, PageUp: 0.5 }[key];
  return by ? tenth(speed + by) : key === 'Home' ? SPEEDS.slowest : key === 'End' ? SPEEDS.fastest : null;
}

/** How fast something plays. Always in view, above the main button. `onTick` is each tenth the finger passes, to be felt. */
export function SpeedSlider({ speed, onTick }: { speed: Signal<number>; onTick?: () => void }) {
  const track = useRef<HTMLSpanElement>(null);
  const set = (next: number) => {
    if (next === speed.peek()) return;
    speed.value = next;
    onTick?.();
  };
  const press = (down: PointerEvent) => {
    const element = down.currentTarget as HTMLElement;
    const { left, width } = track.current!.getBoundingClientRect();
    const follow = (event: PointerEvent) => { if (event.pointerId === down.pointerId) set(speedAt((event.clientX - left) / width)); };
    const stop = new AbortController();
    const end = (event: PointerEvent) => { if (event.pointerId === down.pointerId) stop.abort(); };
    element.setPointerCapture(down.pointerId);
    element.addEventListener('pointermove', follow, stop);
    element.addEventListener('pointerup', end, stop);
    element.addEventListener('pointercancel', end, stop);
    follow(down);
  };
  return (
    <div class="speed-slider" role="slider" tabIndex={0} aria-label="Speed" aria-valuemin={SPEEDS.slowest} aria-valuemax={SPEEDS.fastest}
      aria-valuenow={speed.value} aria-valuetext={`${speed.value} times`} style={{ '--at': shareOf(speed.value), '--one': shareOf(1) }}
      onPointerDown={press} onKeyDown={(event) => {
        const next = speedAfter(speed.peek(), event.key);
        if (next === null) return;
        event.preventDefault();
        set(next);
      }}>
      <span class="speed-value number">{speed.value}<small>×</small></span>
      <span ref={track} class="speed-track" />
    </div>
  );
}
