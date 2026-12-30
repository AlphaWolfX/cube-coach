import './SpeedControl.css';
import type { Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';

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

export interface SpeedControlProps {
  speed: Signal<number>;
  /** Each tenth the finger passes, to be felt. */
  onTick?: () => void;
  /** The page's main button. It makes room while the speed is being chosen. */
  children: ComponentChildren;
}

/** How fast something plays: a small button, and a slider where the main button was once it's pressed. */
export function SpeedControl({ speed, onTick, children }: SpeedControlProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="speed-button number" aria-label={`Speed, ${speed.value} times`} aria-expanded={open} onClick={() => setOpen(!open)}>
        {speed.value}<small>×</small>
      </button>
      {open ? <SpeedSlider speed={speed} onTick={onTick} /> : children}
    </>
  );
}

function SpeedSlider({ speed, onTick }: Omit<SpeedControlProps, 'children'>) {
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
      <span ref={track} class="speed-track" />
    </div>
  );
}
