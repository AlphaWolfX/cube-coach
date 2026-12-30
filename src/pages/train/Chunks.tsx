import './Chunks.css';
import type { ComponentChildren } from 'preact';
import type { Beat } from '../../lastlayer';
import { turnSpoken, turnText } from '../../ui';

export interface ChunksProps {
  beats: readonly Beat[];
  /** The beat that's being turned or comes next. Those before it are done. Null marks none. */
  at: number | null;
  onChunk?: (index: number) => void;
  /** Goes before them, in the same rows. */
  before?: ComponentChildren;
}

/** An algorithm in the pieces it's learned in. */
export function Chunks({ beats, at, onChunk, before }: ChunksProps) {
  const chunks = Array.from({ length: (beats.at(-1)?.chunk ?? -1) + 1 }, (_, i) => beats.flatMap((beat, k) => (beat.chunk === i ? [{ ...beat, k }] : [])));
  return (
    <div class="chunks number">
      {before}
      {chunks.map((turns, i) => {
        const state = at === null ? undefined : at > turns.at(-1)!.k ? 'done' : at >= turns[0].k ? 'now' : undefined;
        const inside = turns.map(({ text, k }) => (
          <span key={k} data-turn={at === null ? undefined : k < at ? 'done' : k === at ? 'now' : undefined}>{turnText(text)}</span>
        ));
        const spoken = turnSpoken(turns.map(({ text }) => text).join(' '));
        return onChunk
          ? <button key={i} type="button" class="chunk" data-state={state} aria-label={`Show ${spoken}`} onClick={() => onChunk(i)}>{inside}</button>
          : <span key={i} class="chunk" data-state={state} role="img" aria-label={spoken}>{inside}</span>;
      })}
    </div>
  );
}
