import './AlgLine.css';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { type Fit, fitLine, fitTurns } from './fit';
import { Patterns } from './Patterns';

export interface AlgLineProps {
  /** The whole algorithm, in its brackets. */
  groups: readonly (readonly string[])[];
  /** How many of its turns are made: the next one is highlighted. Without it, none is. */
  at?: number;
  /** Something else has to be done first, such as taking back a wrong turn: nothing is highlighted meanwhile. */
  waits?: boolean;
  /** The largest it's written, in px, where there's less room than usual. */
  most?: number;
  /** Where it's the content of the page: on up to this many lines, each one taken only if it would be smaller than `least` px without it. */
  lines?: number;
  least?: number;
  /** Tapping a turn, for example to see the cube there. */
  onTurn?: (index: number) => void;
}

/** What's measured of an algorithm once it's drawn: its brackets in heights of the letters, and the room in px. */
interface Measured { of: string; widths: number[]; room: number }

/**
 * A whole algorithm, large, on one line: as large as the width allows. The turn that's due is highlighted, and the
 * ones that are made stay, dimmed. A long one stands on two lines, or on as many as it's given, broken between two brackets.
 */
export function AlgLine({ groups, at, waits, most, lines, least, onTurn }: AlgLineProps) {
  const box = useRef<HTMLDivElement>(null);
  const of = groups.map((turns) => turns.join(' ')).join('|');
  const [measured, setMeasured] = useState<Measured | null>(null);
  const known = measured?.of === of ? measured : null;
  const limits = { most, lines, least };
  const fit: Fit = known ? fitLine(known.widths, known.room, limits) : fitTurns(groups, roomOf(box.current), limits);
  const breaks = fit.first ? [fit.first, ...(fit.more ?? [])] : [];
  useLayoutEffect(() => {
    const measure = () => {
      const row = box.current?.querySelector<HTMLElement>('.patterns');
      const room = roomOf(box.current);
      if (!row || !room) return;
      const size = parseFloat(getComputedStyle(row).fontSize);
      // A px more for each: the browser rounds them.
      const widths = [...row.querySelectorAll<HTMLElement>('.pattern')].map((group) => (group.offsetWidth + 1) / size);
      if (widths.some((width) => !width) || !size) return;
      setMeasured((last) => (last && last.of === of && last.room === room && last.widths.every((width, i) => Math.abs(width - widths[i]) < 0.02) ? last : { of, widths, room }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined' || !box.current) return undefined;
    const watching = new ResizeObserver(measure);
    watching.observe(box.current);
    return () => watching.disconnect();
  }, [of]);
  return (
    <div ref={box} class="alg-line" data-lines={breaks.length + 1} data-waits={waits || undefined}>
      <Patterns groups={groups} size={fit.size} at={at} breakAt={breaks} onTurn={onTurn} />
    </div>
  );
}

/** The room for the line, in px. Before it's drawn, that's a narrow phone. */
const roomOf = (box: HTMLElement | null): number => box?.clientWidth || 351;
