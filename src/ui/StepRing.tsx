import './steps.css';
import { useMemo, useRef } from 'preact/hooks';
import { type Live, read } from './reactive';
import { type SolveSteps, type Track, currentStep, reached } from './steps';
import { StepTrack, describe } from './StepTrack';

/** Room for the ring: the screen less 8 on each side, at 393 wide. */
const SIZE = 377;
const THICKNESS = 5;
const RADIUS = (SIZE - THICKNESS) / 2;
export const TRACK: Track = { size: 2 * Math.PI * RADIUS, thickness: THICKNESS, gap: 10, pairGap: 5, closed: true };

const at = (point: number) => {
  const angle = point / RADIUS;
  return `${(SIZE / 2 + RADIUS * Math.sin(angle)).toFixed(2)} ${(SIZE / 2 - RADIUS * Math.cos(angle)).toFixed(2)}`;
};
const arc = (from: number, to: number) => (to - from < 0.05 ? `M${at(from)}h.01`
  : `M${at(from)}A${RADIUS} ${RADIUS} 0 ${to - from > Math.PI * RADIUS ? 1 : 0} 1 ${at(to)}`);
const turned = (point: number) => `rotate(${((point / RADIUS) * 180) / Math.PI} ${SIZE / 2} ${SIZE / 2})`;

export interface StepRingProps {
  data: Live<SolveSteps>;
  /** Tapping a section. Without it the ring only shows. */
  onStep?: (index: number) => void;
  /** Fades it away, for when the cube isn't being timed. */
  hidden?: boolean;
}

/**
 * The steps of a solve as a thin ring, starting at the top, and always a whole circle. While solving there are two
 * small marks: a dot at the end of what's filled, and a tick where the usual pace would be. When it's over, each
 * part is as long as that step took, pale for as much of it as nothing was turned.
 */
export function StepRing({ data, onStep, hidden }: StepRingProps) {
  const end = useRef<SVGGElement>(null);
  const pace = useRef<SVGGElement>(null);
  const value = read(data);
  // Once it's over there's no pace to be ahead of: the whole circle is what it took.
  const cut = useMemo(() => reached(value), [value]);
  const isOver = value.status === 'done' || value.status === 'stopped';
  const now = value.status === 'solving' ? value.steps[currentStep(value)]?.kind : undefined;
  return (
    <>
      <svg class="step-ring" data-hidden={hidden || undefined} viewBox={`0 0 ${SIZE} ${SIZE}`} role={onStep ? 'group' : 'img'} aria-label={describe(value)}>
        <StepTrack data={value.status === 'stopped' ? cut : data} fit={isOver ? 'own' : 'pace'} detail={isOver} track={TRACK} path={arc} onStep={onStep} onMarks={(filled, usual) => {
          end.current!.setAttribute('transform', turned(filled));
          pace.current!.setAttribute('transform', turned(usual));
        }} />
      </svg>
      <svg class="step-ring step-ring-marks" data-hidden={!now || undefined} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        <g ref={end} data-step={now}><circle class="step-end" cx={SIZE / 2} cy={THICKNESS / 2} r="4.5" /></g>
        <g ref={pace}><rect class="step-pace" x={SIZE / 2 - 1.5} y={THICKNESS / 2 - 7.5} width="3" height="15" rx="1.5" /></g>
      </svg>
    </>
  );
}
