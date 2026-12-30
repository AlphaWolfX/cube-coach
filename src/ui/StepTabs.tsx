import './StepTabs.css';
import type { ReadonlySignal } from '@preact/signals';
import { type SolveSteps, stepName } from './steps';

export interface StepTabsProps {
  data: SolveSteps;
  /** The steps being looked at. Null is all of them. */
  selected: readonly number[] | null;
  /** The one being played. A little brighter. */
  now?: ReadonlySignal<number>;
  /** Steps with something to win: a small dot below them. */
  worth?: readonly number[];
  onStep: (index: number) => void;
}

/** Every step of a solve to choose from, in the colours of the bar: Cross, the four pairs, OLL and PLL. A mistake is an exclamation mark between them. */
export function StepTabs({ data: { steps }, selected, now, worth, onStep }: StepTabsProps) {
  const playing = now?.value;
  return (
    <div class="step-tabs" role="group" aria-label="Steps">
      {steps.map((step, i) => {
        const name = stepName(steps, i);
        return (
          <button key={i} type="button" data-step={step.kind} data-now={i === playing || undefined} data-worth={worth?.includes(i) || undefined} aria-label={worth?.includes(i) ? `${name}, something to win` : name} aria-pressed={selected?.includes(i) ?? false}
            disabled={step.time === null && steps[i - 1]?.time === null} onClick={() => onStep(i)}><span>{step.kind === 'mistake' ? '!' : name.replace('Pair ', '')}</span></button>
        );
      })}
    </div>
  );
}
