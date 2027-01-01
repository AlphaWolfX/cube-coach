import './coach.css';
import type { ComponentChildren } from 'preact';
import type { Alg as AlgInView } from '../../app/coached';
import { useApp } from '../../app/context';
import { type Walk, countIn } from '../../app/walks';
import { AlgLine, Button, atAGlance, turnText } from '../../ui';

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
      <p class={headline ? 'body second' : `coach-thought${quiet ? ' second' : ''}`} data-long={atAGlance(text).length > TWO_LINES || undefined} data-wrong={wrong || undefined} role="status">{unbroken(text)}</p>
    </div>
  );
}
/** As much as fits on two large lines. */
const TWO_LINES = 54;
/** What of it is read in a glance, and "white-blue" stays in one piece. */
const unbroken = (text: string) => turnText(atAGlance(text)).replaceAll('-', '\u2011');

/** The turns of a walk in its patterns, all in view on one line. With `at` there's one that's due: -1 is none, and halfway between two stands for another turn there. */
export function WalkTurns({ walk, at, onTurn }: { walk: Walk; at?: number; onTurn?: (at: number) => void }) {
  if (!countIn(walk)) return null;
  const groups = [walk.before.map(({ text }) => text)];
  for (const { turns, joins } of walk.ideas) {
    if (!joins) groups.push([]);
    groups.at(-1)!.push(...turns.map(({ text }) => text));
  }
  // Turns that were made before the first idea can't be played alone.
  return <AlgLine groups={groups.filter(({ length }) => length)} at={at === undefined || at < 0 ? undefined : at} onTurn={onTurn && ((turn) => onTurn(Math.max(turn, walk.before.length)))} />;
}

/**
 * The whole algorithm, large, on one line and in its brackets. The turn that's due is highlighted, unless a wrong one
 * has to be taken back first, and the ones that are made stay where they were.
 */
export function AlgTurns({ patterns, done, wrong, most }: Pick<AlgInView, 'patterns' | 'done'> & { wrong?: boolean; /** The largest it's written, where there's little room. */ most?: number }) {
  return <AlgLine groups={patterns} at={done} waits={wrong} most={most} />;
}
export const Alg = (alg: Parameters<typeof AlgTurns>[0]) => <div class="coach-alg"><AlgTurns {...alg} /></div>;

export function ConnectButton() {
  const { link } = useApp();
  const isBusy = link.status.value === 'connecting';
  if (link.status.value === 'unsupported') return null;
  return <Button busy={isBusy} onPress={() => void link.connect()}>{isBusy ? 'Connecting' : 'Connect cube'}</Button>;
}
