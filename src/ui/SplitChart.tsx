import './charts.css';
import './steps.css';
import { classes } from './reactive';
import { GROUP_NAMES, type StepGroup } from './steps';

export interface SplitChartProps {
  /** Milliseconds, in solving order. */
  steps: readonly { kind: StepGroup; time: number; target?: number }[];
  onStep?: (kind: StepGroup) => void;
}

const seconds = (ms: number) => (ms / 1_000).toFixed(1);

/**
 * Where the time goes, all bars from zero on one scale. The tick is the target, and
 * the step furthest over it stands out: that's the one to work on.
 */
export function SplitChart({ steps, onStep }: SplitChartProps) {
  const most = Math.max(1, ...steps.flatMap(({ time, target }) => [time, target ?? 0]));
  const over = steps.map(({ time, target }) => (target === undefined ? 0 : time - target));
  const worst = Math.max(...over) > 0 ? over.indexOf(Math.max(...over)) : -1;
  return (
    <ul class="split body">
      {steps.map(({ kind, time, target }, i) => {
        const name = classes('split-row', i === worst && 'split-worst');
        const label = `${GROUP_NAMES[kind]}, ${seconds(time)} seconds${target === undefined ? '' : `, target ${seconds(target)}`}`;
        const inside = (
          <>
            <span>{GROUP_NAMES[kind]}</span>
            <svg width="100%" height="16" aria-hidden="true">
              <rect class="split-bar" y="5" height="6" rx="3" width={`${(time / most) * 100}%`} />
              {target !== undefined && (
                <svg x={`${(target / most) * 100}%`} overflow="visible"><rect class="split-target" x="-3.5" width="5" height="16" rx="2.5" /></svg>
              )}
            </svg>
            <b>{seconds(time)}</b>
          </>
        );
        return (
          <li key={kind} data-step={kind}>
            {onStep ? <button type="button" class={name} aria-label={label} onClick={() => onStep(kind)}>{inside}</button>
              : <div class={name} role="img" aria-label={label}>{inside}</div>}
          </li>
        );
      })}
    </ul>
  );
}
