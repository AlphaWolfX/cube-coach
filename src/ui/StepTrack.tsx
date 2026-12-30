import { useLayoutEffect, useRef } from 'preact/hooks';
import { type Feel, SMOOTH, onFrame, pull, reducedMotion } from './motion';
import { type Live, read } from './reactive';
import { type Shares, type SolveSteps, type Track, currentStep, place, pointAt, shares, stepName } from './steps';

/** Lets sizes glide when a step ends, without ever holding back the filling itself. */
class Settling {
  shown: number[] = [];
  private late: number[] = [];
  private speed: number[] = [];

  constructor(private readonly feel: Feel = SMOOTH) {}

  /** The truth jumped to `next`: keep showing what was there and close the difference over time. */
  jump(next: number[]): void {
    if (this.shown.length !== next.length || reducedMotion()) {
      this.late = next.map(() => 0);
      this.speed = next.map(() => 0);
    } else this.late = next.map((value, i) => this.shown[i] - value);
    this.shown = next.map((value, i) => value + this.late[i]);
  }

  move(next: number[], seconds: number): boolean {
    let moving = false;
    this.late.forEach((late, i) => {
      if (!late && !this.speed[i]) return;
      [this.late[i], this.speed[i]] = pull(late, this.speed[i], 0, this.feel, seconds);
      if (Math.abs(this.late[i]) < 2e-4 && Math.abs(this.speed[i]) < 2e-3) this.late[i] = this.speed[i] = 0;
      else moving = true;
    });
    this.shown = next.map((value, i) => value + this.late[i]);
    return moving;
  }
}

const flat = ({ lengths, filled, usual }: Shares) => [...lengths, ...filled, usual];
const seconds = (ms: number) => (ms / 1_000).toFixed(1);

export const describe = ({ steps, status }: SolveSteps): string => (status === 'ready' ? 'Steps of the solve'
  : steps.map((step, i) => step.time !== null && `${stepName(steps, i)} ${step.time ? `${seconds(step.time)} seconds` : 'skipped'}`)
    .filter(Boolean).join(', ') || 'Solving');

export interface TrackProps {
  data: Live<SolveSteps>;
  fit?: 'pace' | 'own';
  track: Track;
  /** Draws from one point on the line to another. */
  path: (from: number, to: number) => string;
  /** The rest are dimmed. */
  selected?: number | null;
  /** Shows thinking paler than turning, for steps that say how long the thinking was. */
  detail?: boolean;
  onStep?: (index: number) => void;
}

/**
 * The sections of a solve, for StepRing and StepBar. Preact draws it when a step
 * begins or ends; in between, frames move the lines directly.
 */
export function StepTrack({ data, fit = 'pace', track, path, selected = null, detail = false, onStep }: TrackProps) {
  const value = read(data);
  const root = useRef<SVGGElement>(null);
  const settling = useRef<Settling>(null);
  settling.current ??= new Settling();
  const now = currentStep(value);
  const count = value.steps.length;
  const kinds = value.steps.map(({ kind }) => kind);

  useLayoutEffect(() => {
    if (!track.size) return;
    const lines = [...root.current!.querySelectorAll<SVGPathElement>('path[data-line]')];
    const drawn: string[] = [];
    const paint = () => {
      const { shown } = settling.current!;
      const lengths = shown.slice(0, count);
      const spans = place(kinds, { lengths, filled: shown.slice(count, 2 * count) }, track);
      const usual = shown[2 * count];
      const point = pointAt(usual, lengths, spans);
      // Less than this over the usual total would only look like a flaw in the line.
      const mark = track.size - point < 3 * track.thickness ? Infinity : point;
      const past = mark + track.thickness / 2;
      const line = (from: number, to: number) => (from > to ? '' : path(from, to));
      const parts = spans.flatMap(({ from, to, fill }, i) => {
        const step = value.steps[i];
        const thinking = detail && step.time ? from + (to - from) * Math.min(1, (step.thinking ?? 0) / step.time) : from;
        return [
          line(from, Math.min(to, mark)), line(Math.max(from, past), to),
          detail && thinking > from ? line(from, thinking) : '',
          thinking < fill || fill === from ? line(thinking, Math.min(fill, mark)) : '', line(Math.max(from, past), fill),
          ...(onStep ? [line(from, to)] : []),
        ];
      });
      parts.forEach((d, i) => {
        if (drawn[i] === d) return;
        drawn[i] = d;
        lines[i].setAttribute('d', d);
      });
    };

    settling.current!.jump(flat(shares(value, fit)));
    paint();
    const stop = onFrame((dt) => {
      const moving = settling.current!.move(flat(shares(value, fit)), dt);
      paint();
      if (!moving && value.status !== 'solving') stop();
    });
    return stop;
  }, [value, fit, detail, selected, track.size, track.thickness, !!onStep]);

  return (
    <g ref={root} class="steps" stroke-width={track.thickness}>
      {value.steps.map((step, i) => {
        const filling = value.status === 'done' || step.time !== null || i === now;
        const state = value.status === 'ready' || !filling ? 'todo' : i !== now ? 'done' : value.status === 'solving' ? 'now' : 'cut';
        return (
          <g key={i} data-step={step.kind} data-state={state} data-dim={selected !== null && selected !== i ? '' : undefined}>
            <path data-line class="step-room" />
            <path data-line class="step-room step-thin" />
            <path data-line class="step-pale" />
            <path data-line class="step-fill" />
            <path data-line class="step-fill step-thin" />
            {onStep && (
              <path data-line class="step-hit" role="button" tabIndex={0}
                aria-label={`${stepName(value.steps, i)}${step.time === null ? '' : `, ${seconds(step.time)} seconds`}`}
                onClick={() => onStep(i)}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onStep(i); }} />
            )}
          </g>
        );
      })}
    </g>
  );
}
