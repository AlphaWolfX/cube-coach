import './Patterns.css';
import { namesOf } from '../cube/triggers';
import { isPrime, turnSpoken, turnText } from './TurnStrip';

/** done: made. due: comes next. coming: after that. wasted: not needed. wrong: a mistake. Without one it's simply there. */
export type TurnMark = 'done' | 'due' | 'coming' | 'wasted' | 'wrong';

export interface PatternsProps {
  /** The turns, in the pieces that go in one breath. */
  groups: readonly (readonly string[])[];
  /** Height of the letters, in px. */
  size: number;
  /** The turn that's due, counted over all of them: the ones before it are done. */
  at?: number;
  /** Says it for every turn instead, and may put a small dot below one, in the colour of a side (a CSS colour). */
  marks?: readonly ({ mark?: TurnMark; dot?: string } | undefined)[];
  /** A new line begins with this bracket, or with each of these. */
  breakAt?: number | readonly number[];
  onTurn?: (index: number) => void;
  onGroup?: (index: number) => void;
}

/**
 * Turns in brackets, standing still: (R U R' U') (R' F). Whatever is said about them, they never move. A bracket that
 * is a trigger has its name above it in small writing, which takes no room of its own.
 */
export function Patterns({ groups, size, at, marks, breakAt, onTurn, onGroup }: PatternsProps) {
  let count = 0;
  const Group = onGroup ? 'button' : 'span';
  const names = namesOf(groups);
  return (
    <p class="patterns number" data-size={size} style={{ '--size': `${size}px` }} role={onTurn || onGroup ? 'group' : 'img'}
      aria-label={groups.map((turns, group) => `${names[group] ? `${names[group]}: ` : ''}${turns.map(turnSpoken).join(', ')}`).join('; ')}>
      {groups.map((turns, group) => {
        const from = count;
        const isDone = at !== undefined && at >= from + turns.length;
        const isNow = at !== undefined && at >= from && !isDone;
        return [
          group > 0 && (typeof breakAt === 'number' ? group === breakAt : breakAt?.includes(group)) && <span key={`break-${group}`} class="pattern-break" />,
          <Group key={group} class="pattern" data-done={isDone || undefined} data-now={isNow || undefined} data-named={names[group] ? '' : undefined} {...(onGroup && { type: 'button', onClick: () => onGroup(group) })}>
            {names[group] && <small class="pattern-name" aria-hidden="true">{names[group]}</small>}
            {turns.map((text) => {
              const index = count++;
              const { mark, dot } = marks?.[index] ?? { mark: at === undefined ? undefined : index < at ? 'done' : index === at ? 'due' : 'coming' } as { mark?: TurnMark; dot?: string };
              const Turn = onTurn ? 'button' : 'span';
              return (
                <Turn key={index} data-mark={mark} data-prime={isPrime(text) || undefined} style={dot ? { '--dot': dot } : undefined}
                  {...(onTurn && { type: 'button', onClick: () => onTurn(index) })}>{turnText(text)}</Turn>
              );
            })}
          </Group>,
        ];
      })}
    </p>
  );
}
