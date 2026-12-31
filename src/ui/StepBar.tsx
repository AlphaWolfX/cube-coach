import './steps.css';
import './StepBar.css';
import { type ReadonlySignal, effect } from '@preact/signals';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { type Live, read, useSize } from './reactive';
import { type SolveSteps, type Track, fractionAt, place, pointAt, shares, stepAt, stepName } from './steps';
import { StepTrack } from './StepTrack';

const THICKNESS = 8;
/** The line is in the middle of a row a finger can take hold of. The names stand under it. */
const ROW = 44;

export interface StepBarProps {
  data: Live<SolveSteps>;
  /** The steps being looked at. The rest are dimmed. Null dims none. */
  selected: readonly number[] | null;
  /** Milliseconds into the solve, for the playhead. A signal moves it without drawing anything again. */
  position: ReadonlySignal<number>;
  /** Dragging along the bar. */
  onScrub: (ms: number, moment: 'start' | 'move' | 'end') => void;
  /** Tapping a step, on its line or on its name. */
  onStep: (index: number) => void;
}

/**
 * The steps of a solve that's over, each with its name under it and thinking paler than turning: where a replay is, how it's moved, and
 * how a step is chosen, all in one. Every step has the room its name needs; how long it took is the number below.
 */
export function StepBar({ data, selected, position, onScrub, onStep }: StepBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const slide = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const value = read(data);
  const { steps } = value;
  const track = useMemo<Track>(() => ({ size: width, thickness: THICKNESS, gap: 6, pairGap: 2.5, closed: false }), [width]);
  const total = Math.max(1, value.elapsed());

  /** Where each step is drawn, and how much of the solve's time it stands for. */
  const layout = () => ({ lengths: shares(value, 'own').lengths, spans: place(steps.map(({ kind }) => kind), shares(value, 'named'), track) });
  const spans = width ? layout().spans : [];
  /** One that never began can't be looked at. */
  const isOpen = (i: number) => !(steps[i].time === null && steps[i - 1]?.time === null);

  useLayoutEffect(() => {
    if (!width) return;
    const { lengths, spans } = layout();
    return effect(() => {
      const x = pointAt(position.value / total, lengths, spans);
      head.current!.style.transform = `translateX(${x.toFixed(2)}px)`;
      slide.current!.setAttribute('aria-valuenow', String(Math.round(position.value)));
      slide.current!.setAttribute('aria-valuetext',
        `${stepName(steps, stepAt(value, position.value))}, ${(position.value / 1_000).toFixed(1)} seconds`);
    });
  }, [value, width, position]);

  // A tap picks the step it's on or under; anything longer or further moves through the solve.
  const press = (down: PointerEvent) => {
    const element = root.current!;
    const { lengths, spans } = layout();
    const x = (event: PointerEvent) => event.clientX - element.getBoundingClientRect().left;
    const ms = (event: PointerEvent) => Math.round(fractionAt(x(event), lengths, spans) * total);
    let scrubbing = false;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      if (!scrubbing && Math.abs(event.clientX - down.clientX) < 4) return;
      if (!scrubbing) element.dataset.scrubbing = '';
      onScrub(ms(event), scrubbing ? 'move' : 'start');
      scrubbing = true;
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      for (const [name, listener] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]] as const) {
        element.removeEventListener(name, listener);
      }
      delete element.dataset.scrubbing;
      if (scrubbing) return onScrub(ms(event), 'end');
      const step = nearest(spans, x(event));
      if (event.type === 'pointerup' && isOpen(step)) onStep(step);
    };
    element.setPointerCapture(down.pointerId);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
  };

  const key = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -500, ArrowRight: 500, PageDown: -5_000, PageUp: 5_000 }[event.key];
    if (!by) return;
    event.preventDefault();
    onScrub(Math.min(total, Math.max(0, position.peek() + by)), 'end');
  };

  return (
    <div ref={root} class="step-bar" onPointerDown={press}>
      <div ref={slide} class="step-slide" onKeyDown={key}
        role="slider" tabIndex={0} aria-label="Solve" aria-valuemin={0} aria-valuemax={Math.round(total)}>
        <svg width={width} height={ROW} aria-hidden="true">
          <StepTrack data={data} fit="named" track={track} selected={selected} detail
            path={(from, to) => `M${from.toFixed(2)} ${ROW / 2}H${Math.max(to, from + 0.01).toFixed(2)}`} />
        </svg>
        <div ref={head} class="step-knob" />
      </div>
      <div class="step-names" role="group" aria-label="Steps">
        {spans.map(({ from, to }, i) => {
          const name = stepName(steps, i);
          return (
            <button key={i} type="button" data-step={steps[i].kind} style={{ left: `${((from + to) / 2).toFixed(2)}px` }}
              aria-pressed={selected?.includes(i) ?? false} aria-label={name} disabled={!isOpen(i)} onClick={() => onStep(i)}>
              {steps[i].kind === 'mistake' ? '!' : name.replace('Pair ', '')}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The step whose line is under a point, or the one nearest to it. */
function nearest(spans: readonly { from: number; to: number }[], x: number): number {
  let best = 0;
  spans.forEach(({ from, to }, i) => {
    const far = (one: { from: number; to: number }) => Math.max(one.from - x, x - one.to, 0);
    if (far({ from, to }) < far(spans[best])) best = i;
  });
  return best;
}
