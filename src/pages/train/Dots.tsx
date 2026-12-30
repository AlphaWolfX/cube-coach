import './Dots.css';
import type { Aim } from '../../app/aim';
import { IN_A_ROW, type ItemId, rightInARow, streak } from '../../training';
import type { Practice } from '../../app/practice';

/** One dot for each time a case has to go right in a row, or within its target. */
export function Dots({ practice, item, aim }: { practice: Practice; item: ItemId; aim?: Aim }) {
  practice.goes.value;
  const done = aim ? streak(practice.attempts, aim) : Math.min(IN_A_ROW, rightInARow(practice.attempts.filter((go) => go.item === item)));
  return (
    <div class="dots" role="img" aria-label={`${done} of ${IN_A_ROW} in a row`}>
      {Array.from({ length: IN_A_ROW }, (_, i) => <span key={i} data-done={i < done || undefined} />)}
    </div>
  );
}
