import './charts.css';
import { useMemo, useRef, useState } from 'preact/hooks';
import { classes, useSize } from './reactive';

interface Scale { from: number; to: number; ticks: readonly { at: number; label: string }[] }
interface Dot { x: number; y: number; id: string; outside: boolean }

/** The same as `TimeChart` in src/progress. */
export interface TrendData {
  x: Scale;
  y: Scale;
  points: readonly Dot[];
  band: readonly { x: number; low: number; high: number }[];
  line: readonly { x: number; y: number }[];
  bests: readonly Dot[];
}

export interface TrendChartProps {
  data: TrendData;
  /** What's aimed for, as a dashed line with a few words on it. */
  goal?: { at: number; text: string; onPress?: () => void };
  /** What to write about a dot while it's touched. */
  describe: (dot: Dot) => string;
  height?: number;
  /** Said aloud. */
  label: string;
}

const RIGHT = 40;
const TOP = 26;
const BOTTOM = 26;
/** A record this near the finger counts as touched, though a dot may be nearer. */
const NEAR = 10;

/** How solves went over time: each a dot, records ringed, and a line through them all. The scale is written beside it, so a small change can't pass for a big one. */
export function TrendChart({ data, goal, describe, height = 220, label }: TrendChartProps) {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const [touched, setTouched] = useState<Dot | null>(null);
  const right = width - RIGHT;

  const { x, y, bests } = useMemo(() => {
    const across = data.x.to - data.x.from;
    const x = (at: number) => 4 + (across ? (at - data.x.from) / across : 0.5) * (right - 8);
    return {
      x,
      // One that was soon beaten makes way for the one that beat it.
      bests: data.bests.filter((dot, i, all) => i === all.length - 1 || x(all[i + 1].x) - x(dot.x) > NEAR),
      y: (at: number) => TOP + (1 - (Math.min(at, data.y.to) - data.y.from) / (data.y.to - data.y.from)) * (height - TOP - BOTTOM),
    };
  }, [data, right, height]);

  // Hundreds of dots, and touching the chart changes none of them.
  const marks = useMemo(() => width > 0 && (
    <>
      {data.y.ticks.map(({ at, label }) => (
        <g key={at}>
          <line class="trend-grid" x1="0" x2={right} y1={y(at)} y2={y(at)} />
          <text class="chart-label" x={width} y={y(at)} dy=".35em" text-anchor="end">{label}</text>
        </g>
      ))}
      {data.x.ticks.map(({ at, label }) => (
        <text key={at} class="chart-label" x={x(at)} y={height - 4} text-anchor={x(at) > right - 24 ? 'end' : x(at) < 24 ? 'start' : 'middle'}>{label}</text>
      ))}
      {data.band.length > 0 && (
        <path class="trend-band" d={`M${[...data.band.map((one) => [one.x, one.high]), ...data.band.toReversed().map((one) => [one.x, one.low])]
          .map(([at, value]) => `${x(at).toFixed(1)} ${y(value).toFixed(1)}`).join('L')}Z`} />
      )}
      {data.points.map((dot) => <circle key={dot.id} class="trend-dot" cx={x(dot.x)} cy={y(dot.y)} r={data.line.length ? 1.75 : 2.75} />)}
      {data.line.length > 0 && <polyline class="trend-values" points={data.line.map((one) => `${x(one.x).toFixed(1)},${y(one.y).toFixed(1)}`).join(' ')} />}
      {bests.map((dot) => <circle key={dot.id} class="trend-best" cx={x(dot.x)} cy={y(dot.y)} r="3.5" />)}
      {goal && <line class="trend-goal" x1="0" x2={right} y1={y(goal.at)} y2={y(goal.at)} />}
    </>
  ), [data, goal?.at, width, height]);

  const touch = (event: PointerEvent) => {
    if ((event.target as Element).closest('button')) return over();
    const { left, top } = root.current!.getBoundingClientRect();
    const [across, down] = [event.clientX - left, event.clientY - top];
    const away = (dot: Dot) => Math.abs(x(dot.x) - across);
    const nearest = (dots: readonly Dot[], by: (dot: Dot) => number) => dots.reduce<Dot | null>((best, dot) => (!best || by(dot) < by(best) ? dot : best), null);
    const record = nearest(bests, (dot) => Math.hypot(away(dot), y(dot.y) - down));
    setTouched(record && away(record) < NEAR && Math.abs(y(record.y) - down) < 3 * NEAR ? record : nearest(data.points, away));
  };
  const over = () => setTouched(null);

  // Goals are faster than most solves, so there's less in the way under the line.
  const below = goal && y(goal.at) + 24 < height - BOTTOM;
  const words = goal && { class: classes('trend-goal-text', below && 'trend-goal-below'), style: { top: `${y(goal.at)}px` } };

  return (
    <div ref={root} class={classes('trend small', touched && 'trend-touched')} style={{ height: `${height}px` }} role={goal?.onPress ? 'group' : 'img'} aria-label={label}
      onPointerDown={touch}
      onPointerMove={(event) => { if (event.buttons || event.pointerType === 'mouse') touch(event); }}
      onPointerUp={over} onPointerCancel={over} onPointerLeave={over}>
      <svg width={width} height={height} aria-hidden="true">
        <g class="trend-marks">{marks}</g>
        {touched && (
          <>
            <line class="trend-cross" x1={x(touched.x)} x2={x(touched.x)} y1={TOP - 6} y2={height - BOTTOM} />
            <circle class="trend-now" cx={x(touched.x)} cy={y(touched.y)} r="4.5" />
            <text class="trend-value body" x={Math.min(right - 60, Math.max(60, x(touched.x)))} y="13" text-anchor="middle">{describe(touched)}</text>
          </>
        )}
      </svg>
      {goal && (goal.onPress
        ? <button type="button" {...words} onClick={goal.onPress}>{goal.text}</button>
        : <span {...words}>{goal.text}</span>)}
    </div>
  );
}
