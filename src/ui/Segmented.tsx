import './controls.css';
import { useRef, useState } from 'preact/hooks';

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}

/** A choice between two to four short options. Tap one, or slide across: it's chosen when the finger lets go. */
export function Segmented<T extends string>({ options, value, onChange, label }: SegmentedProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  /** The option under the finger, before it's chosen. */
  const [held, setHeld] = useState<number | null>(null);
  const chosen = Math.max(0, options.findIndex((option) => option.value === value));
  const shown = held ?? chosen;
  const choose = (i: number) => { if (options[i].value !== value) onChange(options[i].value); };

  const press = (down: PointerEvent) => {
    const element = root.current!;
    const { left, width, top, bottom } = element.getBoundingClientRect();
    const at = (event: PointerEvent) => Math.min(options.length - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * options.length)));
    const stop = new AbortController();
    const { signal } = stop;
    const end = () => { stop.abort(); setHeld(null); };
    const move = (event: PointerEvent) => {
      const [across, along] = [event.clientX - down.clientX, event.clientY - down.clientY].map(Math.abs);
      // They're scrolling the page or closing a sheet.
      if (along > 6 && along > across) end();
      else setHeld(at(event));
    };
    const up = (event: PointerEvent) => {
      end();
      if (event.clientY > top - 20 && event.clientY < bottom + 20) choose(at(event));
    };
    element.setPointerCapture(down.pointerId);
    setHeld(at(down));
    element.addEventListener('pointermove', move, { signal });
    element.addEventListener('pointerup', up, { signal });
    element.addEventListener('pointercancel', end, { signal });
  };

  return (
    <div ref={root} class="segmented" role="radiogroup" aria-label={label}
      style={{ '--count': options.length, '--index': shown }} onPointerDown={press}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!by) return;
        event.preventDefault();
        const next = (chosen + by + options.length) % options.length;
        choose(next);
        (root.current!.querySelectorAll('button')[next] as HTMLElement).focus();
      }}>
      <span class="segmented-thumb" />
      {options.map((option, i) => (
        <button key={option.value} type="button" role="radio" aria-checked={i === chosen} data-shown={i === shown || undefined} tabIndex={i === chosen ? 0 : -1}
          // From a keyboard or a screen reader. A finger has already chosen.
          onClick={(event) => { if (event.detail === 0) choose(i); }}>{option.text}</button>
      ))}
    </div>
  );
}
