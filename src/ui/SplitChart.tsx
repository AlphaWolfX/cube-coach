import './charts.css';
import './steps.css';
import { Icon } from './Icon';
import type { StepGroup } from './steps';

export interface SplitRow {
  name: string;
  /** For its tone. */
  kind: StepGroup;
  /** Milliseconds not turning, and turning. */
  thinking: number;
  turning: number;
}

export interface SplitChartProps {
  rows: readonly SplitRow[];
  onRow?: (index: number) => void;
  /** Looking and turning as numbers too, under a word for each. Without it a row is its name, its time and the bar, whose pale part is the looking. */
  detail?: boolean;
}

/** Looking, turning and both together in seconds, rounded so that the first two still add up to the third. */
export function splitSeconds({ thinking, turning }: Pick<SplitRow, 'thinking' | 'turning'>): { looking: string; turning: string; both: string } {
  const [looking, both] = [thinking, thinking + turning].map((ms) => Math.round(ms / 100));
  const seconds = (tenths: number) => (tenths / 10).toFixed(1);
  return { looking: seconds(looking), turning: seconds(both - looking), both: seconds(both) };
}

/** What the two halves of a bar are, each beside its shade. */
export const LookingKey = () => <><i class="split-key split-pale" />Looking</>;
export const TurningKey = () => <><i class="split-key" />Turning</>;

/** Where the time goes: for each step its seconds over a bar of looking and turning. All bars are on one scale. */
export function SplitChart({ rows, onRow, detail }: SplitChartProps) {
  const most = Math.max(1, ...rows.map(({ thinking, turning }) => thinking + turning));
  const share = (ms: number) => `${(ms / most) * 100}%`;
  return (
    <ul class="split body" data-detail={detail || undefined}>
      {detail && <li class="split-head small second" aria-hidden="true"><span><LookingKey /></span><span><TurningKey /></span></li>}
      {rows.map((row, i) => {
        const { looking, turning, both } = splitSeconds(row);
        const label = `${row.name}, ${both} seconds: ${looking} looking, ${turning} turning`;
        const inside = (
          <>
            <span class="split-name">{row.name}{onRow && <Icon name="forward" size={14} />}</span>
            {detail && <><span>{looking}</span><span>{turning}</span></>}<b>{both}</b>
            <span class="split-bar"><i class="split-pale" style={{ width: share(row.thinking) }} /><i style={{ width: share(row.turning) }} /></span>
          </>
        );
        return (
          <li key={row.name} data-step={row.kind}>
            {onRow ? <button type="button" class="split-row" aria-label={label} onClick={() => onRow(i)}>{inside}</button>
              : <div class="split-row" role="img" aria-label={label}>{inside}</div>}
          </li>
        );
      })}
    </ul>
  );
}
