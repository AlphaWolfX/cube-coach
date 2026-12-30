import './coach.css';
import type { ComponentChildren } from 'preact';
import { useApp } from '../../app/context';
import { type Walk, countIn } from '../../app/walks';
import { Button, Patterns, turnText } from '../../ui';

/** The one sentence. */
export function Line({ children = '', quiet, wrong }: { children?: string; quiet?: boolean; wrong?: boolean }) {
  return <p class={`coach-line body centre${quiet ? ' second' : ''}`} data-wrong={wrong || undefined} role="status">{unbroken(children)}</p>;
}

/** What it takes, and what it took. Tapping either plays it. The one that's playing is brighter. */
export function Headline({ now, before = '', from, shown, onNow, onBefore }: {
  now: string; before?: string; /** Before it, such as the time that it should come down from. */ from?: string; shown?: 'now' | 'before'; onNow?: () => void; onBefore?: () => void;
}) {
  const part = (text: string, isBright: boolean, onPress?: () => void) => text && (onPress
    ? <button type="button" class={isBright ? '' : 'second'} onClick={onPress}>{text}</button> : <span class={isBright ? '' : 'second'}>{text}</span>);
  return <p class="headline result centre">{from && <span class="second">{from} </span>}{part(now, shown !== 'before', onNow)}{' '}{part(before, shown === 'before', onBefore)}</p>;
}

/**
 * Everything that's said below the cube while they practice. It always takes the same room, so the words can change and
 * nothing moves: one thought, with what it's part of quietly above it, or something large with a line below it.
 */
export function Words({ children: text = '', look = '', wrong, quiet, headline }: {
  children?: string; look?: string; wrong?: boolean; quiet?: boolean; headline?: ComponentChildren;
}) {
  return (
    <div class="coach-words centre">
      {headline || <p class="body second">{unbroken(look)}</p>}
      <p class={headline ? 'body second' : `coach-thought${quiet ? ' second' : ''}`} data-long={text.length > TWO_LINES || undefined} data-wrong={wrong || undefined} role="status">{unbroken(text)}</p>
    </div>
  );
}
/** As much as fits on two large lines. */
const TWO_LINES = 54;
/** "white-blue" stays in one piece. */
const unbroken = (text: string) => turnText(text).replaceAll('-', '\u2011');

/** The turns of a walk in its patterns, all in view. With `at` there's one that's due: -1 is none, and halfway between two stands for another turn there. */
export function WalkTurns({ walk, at, onTurn }: { walk: Walk; at?: number; onTurn?: (at: number) => void }) {
  if (!countIn(walk)) return null;
  const groups = [walk.before.map(({ text }) => text)];
  for (const { turns, joins } of walk.ideas) {
    if (!joins) groups.push([]);
    groups.at(-1)!.push(...turns.map(({ text }) => text));
  }
  // Turns that were made before the first idea can't be played alone.
  return <Patterns groups={groups.filter(({ length }) => length)} size={28} at={at === undefined || at < 0 ? undefined : at} onTurn={onTurn && ((turn) => onTurn(Math.max(turn, walk.before.length)))} />;
}

export function ConnectButton() {
  const { link } = useApp();
  const isBusy = link.status.value === 'connecting';
  if (link.status.value === 'unsupported') return null;
  return <Button busy={isBusy} onPress={() => void link.connect()}>{isBusy ? 'Connecting' : 'Connect cube'}</Button>;
}
