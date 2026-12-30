import './Dots.css';
import { IN_A_ROW, type ItemId, isClean } from '../../training';
import type { Practice } from '../../app/practice';

/** One dot for each time a new case has to go right in a row. */
export function Dots({ practice, item }: { practice: Practice; item: ItemId }) {
  practice.goes.value;
  const alone = practice.attempts.filter((go) => go.item === item && go.mode !== 'learn');
  const missed = alone.findLastIndex((go) => !isClean(go));
  const done = Math.min(IN_A_ROW, alone.length - 1 - missed);
  return (
    <div class="dots" role="img" aria-label={`${done} of ${IN_A_ROW} in a row`}>
      {Array.from({ length: IN_A_ROW }, (_, i) => <span key={i} data-done={i < done || undefined} />)}
    </div>
  );
}
