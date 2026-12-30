import './Patterns.css';
import { isPrime, turnSpoken, turnText } from './TurnStrip';

/** done: made. due: comes next. coming: after that. wasted: not needed. wrong: a mistake. Without one it's simply there. */
export type TurnMark = 'done' | 'due' | 'coming' | 'wasted' | 'wrong';

export interface PatternsProps {
  /** The turns, in the pieces that go in one breath. */
  groups: readonly (readonly string[])[];
  /** Height of the letters. */
  size: 17 | 24 | 28 | 56;
  /** The turn that's due, counted over all of them: the ones before it are done. */
  at?: number;
  /** Says it for every turn instead, and may put a small dot below one, in the colour of a side (a CSS colour). */
  marks?: readonly ({ mark?: TurnMark; dot?: string } | undefined)[];
  onTurn?: (index: number) => void;
  onGroup?: (index: number) => void;
}

/** Turns in brackets, standing still: (R U R' U') (R' F). Whatever is said about them, they never move. */
export function Patterns({ groups, size, at, marks, onTurn, onGroup }: PatternsProps) {
  let count = 0;
  const Group = onGroup ? 'button' : 'span';
  return (
    <p class="patterns number" data-size={size} style={{ '--size': `${size}px` }} role={onTurn || onGroup ? 'group' : 'img'} aria-label={groups.map((turns) => turns.map(turnSpoken).join(', ')).join('; ')}>
      {groups.map((turns, group) => (
        <Group key={group} class="pattern" {...(onGroup && { type: 'button', onClick: () => onGroup(group) })}>
          {turns.map((text) => {
            const index = count++;
            const { mark, dot } = marks?.[index] ?? { mark: at === undefined ? undefined : index < at ? 'done' : index === at ? 'due' : 'coming' } as { mark?: TurnMark; dot?: string };
            const Turn = onTurn ? 'button' : 'span';
            return (
              <Turn key={index} data-mark={mark} data-prime={isPrime(text) || undefined} style={dot ? { '--dot': dot } : undefined}
                {...(onTurn && { type: 'button', onClick: () => onTurn(index) })}>{turnText(text)}</Turn>
            );
          })}
        </Group>
      ))}
    </p>
  );
}

/** One pattern alone, large. The next one takes its place. */
export function PatternRow({ turns, done }: { turns: readonly string[]; done: number }) {
  return <div key={turns.join(' ')} class="pattern-row" data-long={turns.length > 4 || undefined}><Patterns groups={[turns]} size={56} at={done} /></div>;
}
