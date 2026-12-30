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
  /** Said aloud. With `onPress` it's said instead of the number, so include that. Without, it says what the number is. */
  label?: string;
}

const decimals = (text: string) => text.length - (text.indexOf('.') + 1 || text.length);

/**
 * A number that never jiggles: every digit is as wide as the next, and when there's one more the rest glide
 * aside. Keep the same one on the page from before a solve until after it, so the time stays where it is.
 */
export function NumberDisplay({ read, running = false, size = 'time', note, onPress, label }: NumberDisplayProps) {
  const digits = useRef<HTMLSpanElement>(null);
  const shown = useRef({ text: '', width: 0 });
  const latest = useRef(read);
  latest.current = read;

  useLayoutEffect(() => {
    const element = digits.current!;
    const show = () => {
      const text = latest.current();
      if (text === element.textContent) return;
      const before = shown.current;
      const oneMore = text.length === before.text.length + 1 && !reducedMotion();
      if (oneMore && decimals(text) > decimals(before.text)) {
        // Hundredths arrive when the timer stops.
        const last = document.createElement('span');
        last.textContent = text.slice(-1);
        element.replaceChildren(text.slice(0, -1), last);
        last.animate({ opacity: [0, 1] }, { duration: 300, easing: 'ease-out' });
      } else element.textContent = text;
      const width = text.length === before.text.length ? before.width : element.offsetWidth;
      shown.current = { text, width };
      // It's centred, so one more digit would push all the others aside at once.
      if (oneMore && before.width) {
        element.animate([{ transform: `translateX(${(width - before.width) / 2}px)` }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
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
    : <div class={name} data-long={long} role={running ? 'timer' : undefined}>{label && <span class="sr">{label} </span>}{inside}</div>;
}
