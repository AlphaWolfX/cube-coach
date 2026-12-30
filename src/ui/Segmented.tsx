import './controls.css';
import { useRef } from 'preact/hooks';

export interface SegmentedProps<T extends string> {
  options: readonly { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}

/** A choice between two to four short options. Tap one, or slide across. */
export function Segmented<T extends string>({ options, value, onChange, label }: SegmentedProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const choose = (i: number) => { if (options[i] && options[i].value !== value) onChange(options[i].value); };
  const at = (event: PointerEvent) => {
    const { left, width } = root.current!.getBoundingClientRect();
    return Math.min(options.length - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * options.length)));
  };
  return (
    <div ref={root} class="segmented" role="radiogroup" aria-label={label}
      style={{ '--count': options.length, '--index': index }}
      onPointerDown={(event) => { root.current!.setPointerCapture(event.pointerId); choose(at(event)); }}
      onPointerMove={(event) => { if (root.current!.hasPointerCapture(event.pointerId)) choose(at(event)); }}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!by) return;
        event.preventDefault();
        const next = (index + by + options.length) % options.length;
        choose(next);
        (root.current!.querySelectorAll('button')[next] as HTMLElement).focus();
      }}>
      <span class="segmented-thumb" />
      {options.map((option, i) => (
        <button key={option.value} type="button" role="radio" aria-checked={i === index} tabIndex={i === index ? 0 : -1}
          onClick={() => choose(i)}>{option.text}</button>
      ))}
    </div>
  );
}
