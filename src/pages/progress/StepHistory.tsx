import { useMemo, useRef, useState } from 'preact/hooks';
import type { StepChart } from '../../progress';
import type { StepGroup } from '../../ui';
import { useSize } from '../../ui/reactive';
import { splitSeconds } from '../../ui/SplitChart';

const RIGHT = 40;
const TOP = 30;
const BOTTOM = 26;
const HEIGHT = 190;
const GAP = 4;
const WIDEST = 24;
/** Two labels nearer than this would touch. */
const LINE = 14;

/** What one step took over time: looking pale at the bottom, turning on top of it, as in every bar. Touching a column reads it. */
export function StepHistory({ step, data, aim, label }: { step: StepGroup; data: StepChart; /** Milliseconds to get to. */ aim?: number; label: string }) {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const [touched, setTouched] = useState<number | null>(null);
  const right = width - RIGHT;
  const x = (at: number) => ((at - data.x.from) / (data.x.to - data.x.from)) * right;
  const y = (ms: number) => TOP + (1 - ms / data.y.to) * (HEIGHT - TOP - BOTTOM);
  const aimed = aim === undefined ? NaN : y(aim);

  const columns = useMemo(() => width > 0 && data.columns.map(({ from, to, thinking, turning }, i) => {
    const wide = Math.min(WIDEST, x(to) - x(from) - GAP);
    const left = (x(from) + x(to) - wide) / 2;
    const [bottom, middle, top] = [0, thinking, thinking + turning].map(y);
    const round = Math.min(4, wide / 2, Math.max(0, middle - top));
    return (
      <g key={i} data-i={i}>
        <rect class="split-pale" x={left} y={middle + 1} width={wide} height={Math.max(1, bottom - middle - 1)} />
        <path d={`M${left} ${middle - 1}V${top + round}q0 ${-round} ${round} ${-round}h${wide - 2 * round}q${round} 0 ${round} ${round}V${middle - 1}Z`} />
      </g>
    );
  }), [data, width]);

  const touch = (event: PointerEvent) => {
    const at = event.clientX - root.current!.getBoundingClientRect().left;
    const away = data.columns.map(({ from, to }) => Math.abs((x(from) + x(to)) / 2 - at));
    setTouched(away.indexOf(Math.min(...away)));
  };
  const over = () => setTouched(null);
  const column = touched === null ? undefined : data.columns[touched];
  const time = column && splitSeconds(column);

  return (
    <div ref={root} class="step-history small" data-step={step} style={{ height: `${HEIGHT}px` }} role="img" aria-label={label}
      onPointerDown={touch} onPointerMove={(event) => { if (event.buttons || event.pointerType === 'mouse') touch(event); }}
      onPointerUp={over} onPointerCancel={over} onPointerLeave={over}>
      <svg width={width} height={HEIGHT} aria-hidden="true">
        {data.y.ticks.map(({ at, label: text }) => (
          <g key={at}>
            <line class="trend-grid" x1="0" x2={right} y1={y(at)} y2={y(at)} />
            {!(Math.abs(y(at) - aimed) < LINE) && <text class="chart-label" x={width} y={y(at)} dy=".35em" text-anchor="end">{text}</text>}
          </g>
        ))}
        {data.x.ticks.map(({ at, label: text }) => {
          const middle = x(at + 0.5);
          return <text key={at} class="chart-label" x={middle > right - 24 ? right : Math.max(0, middle)} y={HEIGHT - 4} text-anchor={middle > right - 24 ? 'end' : middle < 24 ? 'start' : 'middle'}>{text}</text>;
        })}
        <g class="step-columns" data-touched={touched ?? undefined}>{columns}</g>
        {column && width > 0 && <rect class="step-touched" x={x(column.from)} y={TOP - 4} width={x(column.to) - x(column.from)} height={HEIGHT - TOP - BOTTOM + 4} rx="6" />}
        {aim !== undefined && (
          <>
            <line class="trend-goal" x1="0" x2={right} y1={aimed} y2={aimed} />
            <text class="step-aim" x={width} y={aimed} dy=".35em" text-anchor="end">{(aim / 1_000).toFixed(1)}</text>
          </>
        )}
      </svg>
      {time && <p class="step-read"><span class="strong">{time.both}</span> {time.looking} looking {time.turning} turning</p>}
    </div>
  );
}
