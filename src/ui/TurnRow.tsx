import './TurnRow.css';
import { classes } from './reactive';
import { turnSpoken, turnText } from './TurnStrip';

export interface TurnRowProps {
  /** The turns in the pieces they're thought of in: the ideas of a way, or the chunks of an algorithm. */
  chunks: readonly (readonly string[])[];
  /** The turn that's being shown or comes next, counted over all of them. The ones before it are done. -1 marks none. */
  current: number;
  /** Tapping a turn, or a card with a few of them, plays it. */
  onTurn?: (index: number) => void;
}

/** Up to this many fit in one row, each on its own. More are on cards, one for each chunk. */
const ONE_ROW = 6;

/** A few turns written out, for a route or an algorithm. */
export function TurnRow({ chunks, current, onTurn }: TurnRowProps) {
  let count = 0;
  const parts = chunks.filter(({ length }) => length).map((turns) => turns.map((text) => ({ text, at: count++ })));
  const isOneRow = count <= ONE_ROW;
  const cards = isOneRow ? parts.flatMap((turns) => turns.map((turn) => [turn])) : parts;
  // Not between single turns: then the gaps would say nothing.
  const begins = new Set(isOneRow && count >= parts.length * 2 ? parts.map(([{ at }]) => at) : []);
  return (
    <div class="turn-row number" data-one={isOneRow || undefined} data-marked={current >= 0 || undefined}>
      {cards.map((turns) => {
        const [first, last] = [turns[0].at, turns.at(-1)!.at];
        return (
          <button key={first} type="button" class={classes(first > 0 && begins.has(first) && 'turn-row-chunk')} disabled={!onTurn} onClick={() => onTurn?.(first)}
            data-done={current > last || undefined} aria-current={current >= first && current <= last ? 'step' : undefined}
            aria-label={turnSpoken(turns.map(({ text }) => text).join(' '))}>
            {turns.map(({ text, at }) => <span key={at} data-turn={at < current ? 'done' : at === current ? 'now' : undefined}>{turnText(text)}</span>)}
          </button>
        );
      })}
    </div>
  );
}
