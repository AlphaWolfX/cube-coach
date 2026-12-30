import './StepTimes.css';
import './steps.css';
import { type Live, read } from './reactive';
import { GROUP_NAMES, type SolveSteps, type StepGroup, groupOf } from './steps';

export interface StepTimesProps {
  data: Live<SolveSteps>;
  /** Tapping one, with the index of its first step. */
  onStep?: (index: number) => void;
}

/** How long the cross, all four pairs, OLL and PLL took, named in their tones from the ring. */
export function StepTimes({ data, onStep }: StepTimesProps) {
  const { steps } = read(data);
  return (
    <div class="step-times">
      {(Object.keys(GROUP_NAMES) as StepGroup[]).map((group) => {
        const times = steps.filter(({ kind }) => groupOf(kind) === group).map(({ time }) => time);
        const text = times.includes(null) ? '–' : (times.reduce<number>((sum, time) => sum + time!, 0) / 1_000).toFixed(2);
        return (
          <button key={group} type="button" data-step={group} disabled={!onStep}
            aria-label={`${GROUP_NAMES[group]}, ${text === '–' ? 'not finished' : `${text} seconds`}`}
            onClick={() => onStep?.(steps.findIndex(({ kind }) => groupOf(kind) === group))}>
            <span class="body strong">{text}</span>
            <span class="small">{GROUP_NAMES[group]}</span>
          </button>
        );
      })}
    </div>
  );
}
