import './TurnRow.css';
import { isPrime, turnSpoken, turnText, turnWidth } from './TurnStrip';

export interface TurnRowProps {
  /** The turns in the pieces they're thought of in: the ideas of a way, or the chunks of an algorithm. */
  chunks: readonly (readonly string[])[];
  /** The turn that's being shown or comes next, counted over all of them. The ones before it are done. -1 marks none, and halfway between two stands for another turn there. */
  current: number;
  /** Tapping a turn plays it. */
  onTurn?: (index: number) => void;
}

/** How far apart the turns are: from the edge of the large one, from each other, and what's added between two chunks. */
const [BESIDE, APART, BETWEEN] = [34, 46, 14];
/** How large the one in the middle is. As in TurnRow.css. */
const LARGE = 72;

/** A few turns that go in one breath. They stand still and light up one after the other, until the next few take their place. */
export function PatternRow({ turns, done }: { turns: readonly string[]; done: number }) {
  return (
    <p key={turns.join(' ')} class="pattern-row number" data-long={turns.length > 5 || undefined} role="status" aria-label={turns.map(turnSpoken).join(', ')}>
      {turns.map((text, at) => (
        <span key={at} aria-hidden data-turn={at < done ? 'done' : at === done ? 'next' : undefined} data-prime={isPrime(text) || undefined}>{turnText(text)}</span>
      ))}
    </p>
  );
}

/** A route or an algorithm on one line, like the scramble: this turn in the middle, what's next to its right, what's done to its left. */
export function TurnRow({ chunks, current, onTurn }: TurnRowProps) {
  const turns = chunks.flatMap((chunk) => chunk.map((text, at) => ({ text, begins: at === 0 })));
  const middle = Math.min(Math.max(Math.floor(current), 0), turns.length - 1);
  const beside = (turnWidth(turns[middle]?.text ?? '') * LARGE) / 2 + BESIDE - APART;
  let along = 0;
  const places = turns.map(({ begins }, at) => (along += at && APART + (begins ? BETWEEN : 0)));
  return (
    <div class="turn-row number" data-marked={current >= 0 || undefined}>
      {turns.map(({ text }, at) => (
        <button key={at} type="button" disabled={!onTurn} onClick={() => onTurn?.(at)}
          style={{ '--x': `${places[at] - places[middle] + Math.sign(at - middle) * beside}px` }}
          data-turn={at < current ? 'done' : undefined} data-prime={isPrime(text) || undefined} data-middle={at === middle || undefined}
          aria-current={at === current ? 'step' : undefined} aria-label={turnSpoken(text)}>
          <span>{turnText(text)}</span>
        </button>
      ))}
    </div>
  );
}
