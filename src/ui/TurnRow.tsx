import './TurnRow.css';
import { isPrime, turnSpoken, turnText } from './TurnStrip';

export interface TurnRowProps {
  /** The turns in the pieces they're thought of in: the ideas of a way, or the chunks of an algorithm. */
  chunks: readonly (readonly string[])[];
  /** The turn that's being shown or comes next, counted over all of them. The ones before it are done. -1 marks none, and halfway between two stands for another turn there. */
  current: number;
  /** Tapping a turn plays it. */
  onTurn?: (index: number) => void;
}

/** How far apart the turns are: beside the large one, beside each other, and what's added between two chunks. */
const [BESIDE, APART, BETWEEN] = [68, 46, 14];

/** A route or an algorithm on one line, like the scramble: this turn in the middle, what's next to its right, what's done to its left. */
export function TurnRow({ chunks, current, onTurn }: TurnRowProps) {
  const turns = chunks.flatMap((chunk) => chunk.map((text, at) => ({ text, begins: at === 0 })));
  const middle = Math.min(Math.max(Math.floor(current), 0), turns.length - 1);
  let along = 0;
  const places = turns.map(({ begins }, at) => (along += at && APART + (begins ? BETWEEN : 0)));
  return (
    <div class="turn-row number" data-marked={current >= 0 || undefined}>
      {turns.map(({ text }, at) => {
        const beside = Math.sign(at - middle) * (BESIDE - APART);
        return (
          <button key={at} type="button" disabled={!onTurn} onClick={() => onTurn?.(at)} style={{ '--x': `${places[at] - places[middle] + beside}px` }}
            data-turn={at < current ? 'done' : undefined} data-prime={isPrime(text) || undefined} data-middle={at === middle || undefined}
            aria-current={at === current ? 'step' : undefined} aria-label={turnSpoken(text)}>
            <span>{turnText(text)}</span>
          </button>
        );
      })}
    </div>
  );
}
