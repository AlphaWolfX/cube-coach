import './TurnStrip.css';
import { useRef } from 'preact/hooks';

export interface StripTurn {
  /** Stays the same while the turn moves up, for example its place in the scramble. */
  id: string | number;
  /** As written in notation: R, U', F2. */
  text: string;
  /** Given once half of a double turn is done: how that was written. It stays as it is, with its 2 faded, so nothing jumps. */
  whole?: string;
  /** Undoes a mistake: shown in red. */
  wrong?: boolean;
}

const AHEAD = 3;

/** Anticlockwise, seen from that side. It has a colour of its own. */
export const isPrime = (text: string): boolean => text.endsWith("'");
export const turnText = (text: string): string => text.replaceAll("'", '′');
export const turnSpoken = (text: string): string => text.replaceAll("'", ' prime').replaceAll('2', ' two');

/** What to do now, said aloud. */
export const nextSpoken = ([next]: readonly StripTurn[]): string =>
  (next ? `${next.wrong ? 'Wrong turn. Undo' : 'Next'}: ${turnSpoken(next.text)}` : 'Done');

/** The next turn, large and in the middle, with the ones after it to its right. Done ones leave to the left. */
export function TurnStrip({ turns, onPress }: { turns: readonly StripTurn[]; /** Tapping it, for example to see them all. */ onPress?: () => void }) {
  const before = useRef<{ next?: StripTurn; gone?: StripTurn }>({});
  const [next] = turns;
  if (before.current.next?.id !== next?.id) before.current = { next, gone: before.current.next };
  const { gone } = before.current;
  before.current.next = next;
  // The one just done fades away, and one more than can be seen waits to fade in.
  const shown = [
    ...(gone && !turns.some(({ id }) => id === gone.id) ? [{ ...gone, place: 'gone' }] : []),
    ...turns.slice(0, AHEAD + 2).map((turn, place) => ({ ...turn, place: String(place) })),
  ];
  const label = `${nextSpoken(turns)}${turns.slice(1, AHEAD + 1).map(({ text }) => `, ${turnSpoken(text)}`).join('')}`;
  const inside = shown.map(({ id, text, whole = text, wrong, place }) => {
    const [side, two] = whole.split(/(?=2)/);
    return (
      <span key={id} data-place={place} data-prime={isPrime(whole) || undefined} data-wrong={wrong || undefined}>
        {turnText(side)}{two && <i data-done={whole !== text || undefined}>{two}</i>}
      </span>
    );
  });
  return onPress ? <button type="button" class="turn-strip time" aria-label={label} onClick={onPress}>{inside}</button>
    : <div class="turn-strip time" role="img" aria-label={label}>{inside}</div>;
}
