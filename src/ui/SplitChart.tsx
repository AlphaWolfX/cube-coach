import './charts.css';
import './steps.css';
import { classes } from './reactive';
import type { StepGroup } from './steps';

export interface SplitRow {
  name: string;
  /** For its tone. */
  kind: StepGroup;
  /** Milliseconds not turning, and turning. */
  thinking: number;
  turning: number;
  /** The one to look at first. */
  first?: boolean;
}

export interface SplitChartProps {
  rows: readonly SplitRow[];
  onRow?: (index: number) => void;
}

const seconds = (ms: number) => (ms / 1_000).toFixed(1);

/** Where the time goes, all bars from zero on one scale: thinking pale, then turning, as in a solve's own bar. */
export function SplitChart({ rows, onRow }: SplitChartProps) {
  const most = Math.max(1, ...rows.map(({ thinking, turning }) => thinking + turning));
  const share = (ms: number) => `${(ms / most) * 100}%`;
  return (
    <div class="split">
      <ul class="body">
        {rows.map(({ name, kind, thinking, turning, first }, i) => {
        const time = seconds(thinking + turning);
        const label = `${name}, ${time} seconds, ${seconds(thinking)} of them thinking`;
        const inside = (
          <>
            <span>{name}</span>
            <span class="split-bar"><span class="split-thinking" style={{ width: share(thinking) }} /><span style={{ width: share(turning) }} /></span>
            <b>{time}</b>
          </>
        );
        return (
          <li key={name} data-step={kind}>
            {onRow ? <button type="button" class={classes('split-row', first && 'split-first')} aria-label={label} onClick={() => onRow(i)}>{inside}</button>
              : <div class="split-row" role="img" aria-label={label}>{inside}</div>}
          </li>
        );
      })}
      </ul>
      <p class="split-key small second" aria-hidden="true"><i />Thinking<i />Turning</p>
    </div>
  );
}
