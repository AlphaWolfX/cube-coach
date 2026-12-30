import './charts.css';
import { useMemo, useRef, useState } from 'preact/hooks';
import { useSize } from './reactive';

export interface TrendPoint {
  value: number;
  /** One solve's own result, drawn as a faint dot behind the line. */
  single?: number;
  /** Shown with the value while touching the chart, for example a date. */
  note?: string;
}

export interface TrendChartProps {
  /** Oldest first, one step apart. */
  points: readonly TrendPoint[];
  format: (value: number) => string;
  /** The next target, as a dashed line. */
  goal?: number;
  height?: number;
  /** Said aloud. */
  label: string;
}

const MOST_POINTS = 160;
const RIGHT = 40;
const TOP = 30;
const BOTTOM = 10;

/** Round numbers that cover the range, three or four of them. */
export function ticks(low: number, high: number): number[] {
  // Differences too small to matter shouldn't fill the chart.
  const rough = Math.max(high - low, high / 50, 1e-6) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough * 0.95)!;
  const first = Math.floor(low / step);
  return Array.from({ length: Math.max(Math.ceil(high / step - 1e-9) - first, 1) + 1 }, (_, i) => (first + i) * step);
}

/** Keeps the first and last of a long run, and an even spread in between. */
const thin = <T,>(points: readonly T[]): readonly T[] => (points.length <= MOST_POINTS ? points
  : Array.from({ length: MOST_POINTS }, (_, i) => points[Math.round((i * (points.length - 1)) / (MOST_POINTS - 1))]));

/** How a number has changed. The scale is written beside it, so a small change can't pass for a big one. */
export function TrendChart({ points, format, goal, height = 180, label }: TrendChartProps) {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const [touched, setTouched] = useState<number | null>(null);
  const shown = useMemo(() => thin(points), [points]);

  const { lines, x, y, top } = useMemo(() => {
    const line = [...shown.map(({ value }) => value), ...(goal === undefined ? [] : [goal])];
    // One solve far slower than the rest shouldn't flatten everything else. It's marked at the top instead.
    const singles = shown.flatMap(({ single }) => (single !== undefined && single < Math.max(...line) * 1.4 ? [single] : []));
    const marks = ticks(Math.min(...line, ...singles), Math.max(...line, ...singles));
    const [low, top] = [marks[0], marks[marks.length - 1]];
    return {
      lines: marks,
      x: (i: number) => 4 + (i * (width - RIGHT - 8)) / Math.max(1, shown.length - 1),
      y: (value: number) => TOP + (1 - (value - low) / (top - low || 1)) * (height - TOP - BOTTOM),
      top,
    };
  }, [shown, goal, width, height]);

  const last = shown.length - 1;
  if (last < 0) return null;
  const at = touched ?? last;
  const touch = (event: PointerEvent) => {
    const left = event.clientX - root.current!.getBoundingClientRect().left;
    setTouched(Math.min(last, Math.max(0, Math.round((left - 4) / ((width - RIGHT - 8) / Math.max(1, last))))));
  };

  return (
    <div ref={root} class="trend small" style={{ height }} role="img"
      aria-label={`${label}: from ${format(shown[0].value)} to ${format(shown[last].value)}`}
      onPointerDown={(event) => { root.current!.setPointerCapture(event.pointerId); touch(event); }}
      onPointerMove={(event) => { if (event.buttons || event.pointerType === 'mouse') touch(event); }}
      onPointerUp={() => setTouched(null)} onPointerCancel={() => setTouched(null)} onPointerLeave={() => setTouched(null)}>
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          {lines.map((value) => (
            <g key={value}>
              <line class="trend-line" x1="0" x2={width - RIGHT} y1={y(value)} y2={y(value)} />
              <text class="chart-label" x={width} y={y(value)} dy=".35em" text-anchor="end">{format(value)}</text>
            </g>
          ))}
          {goal !== undefined && <line class="trend-goal" x1="0" x2={width - RIGHT} y1={y(goal)} y2={y(goal)} />}
          {shown.map(({ single }, i) => single !== undefined && (single > top
            ? <path key={i} class="trend-single" d={`M${x(i) - 3} ${y(top) - 3}l3-4 3 4z`} />
            : <circle key={i} class="trend-single" cx={x(i)} cy={y(single)} r="1.5" />))}
          <polyline class="trend-values" points={shown.map(({ value }, i) => `${x(i).toFixed(1)},${y(value).toFixed(1)}`).join(' ')} />
          {touched !== null && <line class="trend-cross" x1={x(at)} x2={x(at)} y1={TOP - 6} y2={height - BOTTOM} />}
          <circle class="trend-now" cx={x(at)} cy={y(shown[at].value)} r="4.5" />
          {touched !== null && (
            <text class="trend-value" x={Math.min(width - RIGHT - 60, Math.max(60, x(at)))} y="13" text-anchor="middle">
              {format(shown[at].value)}{shown[at].note && <tspan class="chart-label" dx="8">{shown[at].note}</tspan>}
            </text>
          )}
        </svg>
      )}
    </div>
  );
}
