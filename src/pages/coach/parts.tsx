import './coach.css';
import { useApp } from '../../app/context';
import { type Walk, countIn } from '../../app/walks';
import { Button, TurnRow, turnText } from '../../ui';

/** The one sentence. "white-blue" stays in one piece. */
export function Line({ children = '', quiet, wrong }: { children?: string; quiet?: boolean; wrong?: boolean }) {
  return <p class={`coach-line body centre${quiet ? ' second' : ''}`} data-wrong={wrong || undefined} role="status">{turnText(children).replaceAll('-', '\u2011')}</p>;
}

/** What it takes, and what it took. Tapping either plays it. The one that's playing is brighter. */
export function Headline({ now, before = '', shown, onNow, onBefore }: {
  now: string; before?: string; shown?: 'now' | 'before'; onNow?: () => void; onBefore?: () => void;
}) {
  const part = (text: string, isBright: boolean, onPress?: () => void) => text && (onPress
    ? <button type="button" class={isBright ? '' : 'second'} onClick={onPress}>{text}</button> : <span class={isBright ? '' : 'second'}>{text}</span>);
  return <p class="headline result centre">{part(now, shown !== 'before', onNow)}{' '}{part(before, shown === 'before', onBefore)}</p>;
}

/** The turns of a walk, in its ideas. */
export function WalkTurns({ walk, at, onTurn }: { walk: Walk; at: number; onTurn?: (at: number) => void }) {
  if (!countIn(walk)) return null;
  const written = [walk.before.map(({ text }) => text)];
  for (const { turns, joins } of walk.ideas) {
    if (!joins) written.push([]);
    written.at(-1)!.push(...turns.map(({ text }) => text));
  }
  // Turns that were made before the first idea can't be played alone.
  return <TurnRow chunks={written} current={at} onTurn={onTurn && ((turn) => onTurn(Math.max(turn, walk.before.length)))} />;
}

export function ConnectButton() {
  const { link } = useApp();
  const isBusy = link.status.value === 'connecting';
  if (link.status.value === 'unsupported') return null;
  return <Button busy={isBusy} onPress={() => void link.connect()}>{isBusy ? 'Connecting' : 'Connect cube'}</Button>;
}
