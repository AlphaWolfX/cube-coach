import './StepTimes.css';
import './steps.css';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Room } from './CubeStage';
import { type Live, classes, read } from './reactive';
import { TRACK } from './StepRing';
import { GROUP_NAMES, type SolveSteps, type StepGroup, groupTime, middleOf, place, reached, shares, slowest, standAround } from './steps';

const GROUPS = Object.keys(GROUP_NAMES) as StepGroup[];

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
      {GROUPS.map((group) => <Time key={group} group={group} steps={steps} isWorst={group === worst} onStep={onStep} />)}
    </div>
  );
}

interface TimeProps { group: StepGroup; steps: SolveSteps['steps']; elapsed?: number; isWorst: boolean; onStep?: (group: StepGroup) => void }

function Time({ group, steps, elapsed, isWorst, onStep }: TimeProps) {
  const { text, spoken } = groupTime(steps, group, elapsed);
  return (
    <button type="button" data-step={group} disabled={!onStep}
      aria-label={`${GROUP_NAMES[group]}, ${spoken}${isWorst ? ', the slowest' : ''}`} onClick={() => onStep?.(group)}>
      <span class={classes('body strong', !isWorst && 'second')}>{text ?? '–'}</span>
      <span class="small">{GROUP_NAMES[group]}</span>
    </button>
  );
}

/** From the ring to a time beside it. */
const CLEAR = 7;

/** The same four times, each beside its own part of the ring. For `around` of a CubeStage, once a solve is over. */
export function RingTimes({ data, compare, onStep, room: { radius, down } }: StepTimesProps & { room: Room }) {
  const root = useRef<HTMLDivElement>(null);
  const value = reached(read(data));
  const { steps, status } = value;
  const elapsed = value.elapsed();
  const worst = compare && status === 'done' ? slowest(steps) : null;
  const shown = GROUPS.filter((group) => groupTime(steps, group, elapsed).text !== null);

  useLayoutEffect(() => {
    const buttons = [...root.current!.children] as HTMLElement[];
    const spans = place(steps.map(({ kind }) => kind), shares(value, 'own'), TRACK);
    const spots = standAround(shown.map((group) => middleOf(steps, group, spans, TRACK)),
      buttons.map(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight })), radius + CLEAR);
    buttons.forEach(({ style }, i) => { style.translate = `calc(${spots[i].x.toFixed(1)}px - 50%) calc(${(spots[i].y + down).toFixed(1)}px - 50%)`; });
  });

  return (
    <div ref={root} class="ring-times">
      {shown.map((group) => <Time key={group} group={group} steps={steps} elapsed={elapsed} isWorst={group === worst} onStep={onStep} />)}
    </div>
  );
}
