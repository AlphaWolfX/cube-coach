import './StepTimes.css';
import './steps.css';
import { type Live, classes, read } from './reactive';
import { GROUP_NAMES, type SolveSteps, type StepGroup, inGroup, slowest } from './steps';

export interface StepTimesProps {
  data: Live<SolveSteps>;
  /** Makes the step stand out that took the most longer than usual. Only once it's known what's usual. */
  compare?: boolean;
  onStep?: (group: StepGroup) => void;
}

/** How long the cross, all four pairs, OLL and PLL took, named in their tones from the ring. */
export function StepTimes({ data, compare, onStep }: StepTimesProps) {
  const { steps, status } = read(data);
  const worst = compare && status === 'done' ? slowest(steps) : null;
  return (
    <div class="step-times">
      {(Object.keys(GROUP_NAMES) as StepGroup[]).map((group) => {
        const times = inGroup(steps, group).map((i) => steps[i].time);
        const text = times.includes(null) ? '–' : (times.reduce<number>((sum, time) => sum + time!, 0) / 1_000).toFixed(1);
        return (
          <button key={group} type="button" data-step={group} disabled={!onStep}
            aria-label={`${GROUP_NAMES[group]}, ${text === '–' ? 'not finished' : `${text} seconds`}${group === worst ? ', the slowest' : ''}`}
            onClick={() => onStep?.(group)}>
            <span class={classes('body strong', group !== worst && 'second')}>{text}</span>
            <span class="small">{GROUP_NAMES[group]}</span>
          </button>
        );
      })}
    </div>
  );
}
