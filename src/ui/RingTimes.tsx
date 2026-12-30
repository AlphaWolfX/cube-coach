import './RingTimes.css';
import './steps.css';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Room } from './CubeStage';
import { type Live, classes, read } from './reactive';
import { TRACK } from './StepRing';
import { GROUP_NAMES, PORTIONS, type Portion, type SolveSteps, type StepGroup, groupTime, middleOf, place, reached, shares, slowest, standAround, worstMistake } from './steps';

export interface RingTimesProps {
  data: Live<SolveSteps>;
  /** Makes the step stand out that took the most longer than usual. Only once it's known what's usual. */
  compare?: boolean;
  /** Tapping a time. For the mistakes it's the place of the worst one. */
  onStep?: (step: StepGroup | number) => void;
  room: Room;
}

interface TimeProps { group: Portion; steps: SolveSteps['steps']; elapsed: number; isWorst: boolean; onStep?: RingTimesProps['onStep'] }

function Time({ group, steps, elapsed, isWorst, onStep }: TimeProps) {
  const { text, spoken } = groupTime(steps, group, elapsed);
  // Anything longer doesn't fit between the ring and the edge.
  const [name, aloud] = group === 'mistake' ? ['Redo', 'Mistake'] : [GROUP_NAMES[group], GROUP_NAMES[group]];
  return (
    <button type="button" data-step={group} disabled={!onStep}
      aria-label={`${aloud}, ${spoken}${isWorst ? ', the slowest' : ''}`} onClick={() => onStep?.(group === 'mistake' ? worstMistake(steps) : group)}>
      <span class={classes('body strong', !isWorst && 'second')}>{text}</span>
      <span class="small">{name}</span>
    </button>
  );
}

/** From the ring to a time beside it. */
const CLEAR = 7;

/**
 * How long the cross, all four pairs, OLL and PLL took, and any mistakes, each in its tone beside its own part of the ring.
 * For `around` of a CubeStage, once a solve is over.
 */
export function RingTimes({ data, compare, onStep, room: { radius, down } }: RingTimesProps) {
  const root = useRef<HTMLDivElement>(null);
  const value = reached(read(data));
  const { steps, status } = value;
  const elapsed = value.elapsed();
  const worst = compare && status === 'done' ? slowest(steps) : null;
  const spans = place(steps.map(({ kind }) => kind), shares(value, 'own'), TRACK);
  const at = (group: Portion) => middleOf(steps, group, spans, TRACK);
  const shown = PORTIONS.filter((group) => groupTime(steps, group, elapsed).text !== null).sort((a, b) => at(a) - at(b));

  useLayoutEffect(() => {
    const buttons = [...root.current!.children] as HTMLElement[];
    const spots = standAround(shown.map(at),
      buttons.map(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight })), radius + CLEAR);
    buttons.forEach(({ style }, i) => { style.translate = `calc(${spots[i].x.toFixed(1)}px - 50%) calc(${(spots[i].y + down).toFixed(1)}px - 50%)`; });
  });

  return (
    <div ref={root} class="ring-times">
      {shown.map((group) => <Time key={group} group={group} steps={steps} elapsed={elapsed} isWorst={group === worst} onStep={onStep} />)}
    </div>
  );
}
