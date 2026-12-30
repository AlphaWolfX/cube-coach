import './NumberDisplay.css';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { onFrame, reducedMotion } from './motion';
import { classes } from './reactive';

export interface NumberDisplayProps {
  /** What to show now. While `running` it's asked on every frame, and only the digits change. */
  read: () => string;
  running?: boolean;
  size?: 'time' | 'result' | 'number';
  /** Small, just after the number, without moving it. For example "+2". */
  note?: ComponentChildren;
  onPress?: () => void;
  /** Said aloud when pressing it does something. */
  label?: string;
}

/** A number that never jiggles: every digit is as wide as the next, and a new digit glides in. */
export function NumberDisplay({ read, running = false, size = 'time', note, onPress, label }: NumberDisplayProps) {
  const digits = useRef<HTMLSpanElement>(null);
  const width = useRef(0);
  const latest = useRef(read);
  latest.current = read;

  useLayoutEffect(() => {
    const element = digits.current!;
    const show = () => {
      const text = latest.current();
      const old = element.textContent!;
      if (text === old) return;
      element.textContent = text;
      if (text.length === old.length && width.current) return;
      const before = width.current;
      width.current = element.offsetWidth;
      // It's centred, so a tenth second would push every digit aside at once.
      if (running && before && !reducedMotion()) {
        element.animate([{ transform: `translateX(${(width.current - before) / 2}px)` }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
      }
    };
    show();
    return running ? onFrame(show) : undefined;
  });

  // Longer than 99.99, so over a minute.
  const long = note && read().length > 5 ? '' : undefined;
  const inside = <><span ref={digits} />{note && <span class="number-note number second">{note}</span>}</>;
  const name = classes('number-display', size);
  return onPress ? <button type="button" class={name} data-long={long} aria-label={label} onClick={onPress}>{inside}</button>
    : <div class={name} data-long={long} role={running ? 'timer' : undefined}>{inside}</div>;
}
