import './steps.css';
import './StepBar.css';
import { type ReadonlySignal, effect } from '@preact/signals';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { classes, type Live, read, useSize } from './reactive';
import {
  type SolveSteps, type Track, fractionAt, place, pointAt, shares, stepAt, stepName,
} from './steps';
import { StepTrack, describe } from './StepTrack';

const THICKNESS = 6;
/** With something to hold on to, the line is stronger too. */
const HELD_THICKNESS = 8;
const HEIGHT = 44;

export interface StepBarProps {
  data: Live<SolveSteps>;
  /** `pace` compares with the usual total, as the ring does. `own` gives the whole width to what happened. */
  fit?: 'pace' | 'own';
  /** Shows thinking paler than turning. */
  detail?: boolean;
  /** The steps being looked at. The rest are dimmed. Null dims none. */
  selected?: readonly number[] | null;
  /** Milliseconds into the solve, for the playhead. A signal moves it without drawing anything again. */
  position?: ReadonlySignal<number>;
  /** Dragging along the bar. */
  onScrub?: (ms: number, moment: 'start' | 'move' | 'end') => void;
  /** Tapping a step. */
  onStep?: (index: number) => void;
  /** Fades it away, for when the cube isn't being timed. */
  hidden?: boolean;
}

/** The same steps as StepRing, as a slim bar under the cube, with the same tick for the usual pace. With `onScrub` it's also how a replay is moved. */
export function StepBar({ data, fit = 'pace', detail, selected = null, position, onScrub, onStep, hidden }: StepBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const pace = useRef<SVGRectElement>(null);
  const { width } = useSize(root);
  const value = read(data);
  const track = useMemo<Track>(() => ({ size: width, thickness: position ? HELD_THICKNESS : THICKNESS, gap: 6, pairGap: 2.5, closed: false }), [width, !position]);
  const total = Math.max(1, value.elapsed());

  const layout = () => {
    const parts = shares(value, fit);
    return { ...parts, spans: place(value.steps.map(({ kind }) => kind), parts, track) };
  };

  useLayoutEffect(() => {
    if (!position || !width) return;
    const { lengths, spans } = layout();
    return effect(() => {
      const x = pointAt(position.value / total, lengths, spans);
      head.current!.style.transform = `translateX(${x.toFixed(2)}px)`;
      root.current!.setAttribute('aria-valuenow', String(Math.round(position.value)));
      root.current!.setAttribute('aria-valuetext',
        `${stepName(value.steps, stepAt(value, position.value))}, ${(position.value / 1_000).toFixed(1)} seconds`);
    });
  }, [value, fit, width, position]);

  // A tap picks a step; anything longer or further moves through the solve.
  const press = (down: PointerEvent) => {
    if (!onScrub && !onStep) return;
    const element = root.current!;
    const { lengths, spans } = layout();
    const ms = (event: PointerEvent) =>
      Math.round(fractionAt(event.clientX - element.getBoundingClientRect().left, lengths, spans) * total);
    let scrubbing = false;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId || !onScrub) return;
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
      if (scrubbing) onScrub!(ms(event), 'end');
      else if (event.type === 'pointerup') onStep?.(stepAt(value, ms(event)));
    };
    element.setPointerCapture(down.pointerId);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
  };

  const key = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -500, ArrowRight: 500, PageDown: -5_000, PageUp: 5_000 }[event.key];
    if (!by || !onScrub || !position) return;
    event.preventDefault();
    onScrub(Math.min(total, Math.max(0, position.peek() + by)), 'end');
  };

  return (
    <div ref={root} class={classes('step-bar', (onScrub || onStep) && 'step-bar-live')} data-hidden={hidden || undefined} onPointerDown={press} onKeyDown={key}
      {...(onScrub ? { role: 'slider', tabIndex: 0, 'aria-label': 'Solve', 'aria-valuemin': 0, 'aria-valuemax': Math.round(total) }
        : { role: 'img', 'aria-label': describe(value) })}>
      <svg width={width} height={HEIGHT} aria-hidden="true">
        <StepTrack data={data} fit={fit} track={track} selected={selected} detail={detail}
          onMarks={(_, usual) => pace.current?.setAttribute('x', (usual - 1.5).toFixed(2))}
          path={(from, to) => `M${from.toFixed(2)} ${HEIGHT / 2}H${Math.max(to, from + 0.01).toFixed(2)}`} />
        {value.status === 'solving' && <rect ref={pace} class="step-pace" x="-9" y={HEIGHT / 2 - 7.5} width="3" height="15" rx="1.5" />}
      </svg>
      {position && <div ref={head} class="step-knob" />}
    </div>
  );
}
