import './TurnRow.css';
import { classes } from './reactive';
import { turnSpoken, turnText } from './TurnStrip';

export interface TurnRowProps {
  turns: readonly string[];
  /** The turn the cube is showing, or -1. The ones before it are done. */
  current: number;
  /** Tapping a turn shows it on the cube. */
  onTurn?: (index: number) => void;
  /** Where natural chunks begin, to leave a little space before them. */
  chunks?: readonly number[];
}

/** More turns than this are drawn smaller. */
const FEW = 4;

/** A few turns written out, for a route or an algorithm. */
export function TurnRow({ turns, current, onTurn, chunks = [] }: TurnRowProps) {
  return (
    <div class="turn-row number" data-long={turns.length > FEW || undefined}>
      {turns.map((turn, i) => (
        <button key={i} type="button" class={classes(i > 0 && chunks.includes(i) && 'turn-row-chunk')} data-done={i < current || undefined}
          aria-label={turnSpoken(turn)} aria-current={i === current ? 'step' : undefined} disabled={!onTurn} onClick={() => onTurn?.(i)}>
          {turnText(turn)}
        </button>
      ))}
    </div>
  );
}
