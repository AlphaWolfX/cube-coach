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
  /**
   * It takes back a turn of the middle layer, which the cube reported as its two sides: this one and the next. That layer's own
   * turn, named by this side. Whoever asks for it asks for the one turn, not for two.
   */
  middle?: { face: 'U' | 'R' | 'F' | 'D' | 'L' | 'B'; quarters: 1 | 2 | 3 };
  /** It takes back one quarter turn of a side that may yet turn out to be half of a turn of the middle layer: nothing is asked back for a moment. */
  unsure?: boolean;
  /**
   * It takes back a turn of two layers, which the cube reported as the side that stayed: the side the hand turns to take it
   * back, the middle layer with it. Whoever asks for it asks for that turn, r′ and not L′, so that the cube is held as before.
   */
  wide?: { face: 'U' | 'R' | 'F' | 'D' | 'L' | 'B'; quarters: 1 | 2 | 3 };
}

const AHEAD = 3;
/** How large each place is written, and the clear space before it, both in heights of the large one. The last one waits out of sight. */
const PLACES = [[1, 0], [0.31, 0.2], [0.27, 0.14], [0.23, 0.13], [0.2, 0.12]] as const;

/** About how wide a turn is written, in heights of its letters, so that R, U′ and F2 all leave the same space beside them. */
export const turnWidth = (text: string): number => 0.62 + (text.includes('2') ? 0.6 : 0) + (isPrime(text) ? 0.26 : 0);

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
    ...turns.slice(0, PLACES.length).map((turn, place) => ({ ...turn, place: String(place) })),
  ];
  const label = `${nextSpoken(turns)}${turns.slice(1, AHEAD + 1).map(({ text }) => `, ${turnSpoken(text)}`).join('')}`;
  /** Where the turn before ends, from the middle. */
  let end = 0;
  const middles = turns.slice(0, PLACES.length).map(({ text, whole = text }, i) => {
    const [size, clear] = PLACES[i];
    const half = (turnWidth(whole) * size) / 2;
    const middle = i ? end + clear + half : 0;
    end = middle + half;
    return middle;
  });
  const inside = shown.map(({ id, text, whole = text, wrong, place }) => {
    const [side, two] = whole.split(/(?=2)/);
    return (
      <span key={id} data-place={place} data-prime={isPrime(whole) || undefined} data-wrong={wrong || undefined}
        style={place === 'gone' ? undefined : { '--x': `${middles[+place].toFixed(3)}em`, '--size': PLACES[+place][0] }}>
        {turnText(side)}{two && <i data-done={whole !== text || undefined}>{two}</i>}
      </span>
    );
  });
  return onPress ? <button type="button" class="turn-strip time" aria-label={label} onClick={onPress}>{inside}</button>
    : <div class="turn-strip time" role="img" aria-label={label}>{inside}</div>;
}
