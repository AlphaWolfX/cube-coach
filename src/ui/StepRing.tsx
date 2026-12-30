import './steps.css';
import { type Live, read } from './reactive';
import type { SolveSteps, Track } from './steps';
import { StepTrack, describe } from './StepTrack';

/** Room for the ring: the screen less 8 on each side, at 393 wide. */
const SIZE = 377;
const THICKNESS = 5;
const RADIUS = (SIZE - THICKNESS) / 2;
const TRACK: Track = { size: 2 * Math.PI * RADIUS, thickness: THICKNESS, gap: 10, pairGap: 5, closed: true };

const at = (point: number) => {
  const angle = point / RADIUS;
  return `${(SIZE / 2 + RADIUS * Math.sin(angle)).toFixed(2)} ${(SIZE / 2 - RADIUS * Math.cos(angle)).toFixed(2)}`;
};
const arc = (from: number, to: number) => (to - from < 0.05 ? `M${at(from)}h.01`
  : `M${at(from)}A${RADIUS} ${RADIUS} 0 ${to - from > Math.PI * RADIUS ? 1 : 0} 1 ${at(to)}`);

export interface StepRingProps {
  data: Live<SolveSteps>;
  /** Tapping a section. Without it the ring only shows. */
  onStep?: (index: number) => void;
  /** Fades it away, for when the cube isn't being timed. */
  hidden?: boolean;
}

/**
 * The steps of a solve as a thin ring, starting at the top. A whole circle is the
 * solver's usual time: finishing sooner leaves it open, running over makes the end thin.
 */
export function StepRing({ data, onStep, hidden }: StepRingProps) {
  return (
    <svg class="step-ring" data-hidden={hidden || undefined} viewBox={`0 0 ${SIZE} ${SIZE}`} role={onStep ? 'group' : 'img'} aria-label={describe(read(data))}>
      <StepTrack data={data} track={TRACK} path={arc} onStep={onStep} />
    </svg>
  );
}
