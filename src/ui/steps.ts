/**
 * The one description of a solve's steps that both the ring and the bar draw.
 * All times are milliseconds.
 */
export type StepKind = 'cross' | 'pair' | 'oll' | 'pll';
/** The four names people time themselves by: F2L is all the pairs together. */
export type StepGroup = 'cross' | 'f2l' | 'oll' | 'pll';

export interface StepTime {
  kind: StepKind;
  /** How long this step usually takes this solver. */
  usual: number;
  /** How long it took: 0 if it was skipped, null until it's finished. */
  time: number | null;
  /** How much of `time` passed before its first turn. */
  thinking?: number;
}

export interface SolveSteps {
  /** ready: before the first turn. solving: the first unfinished step is filling. stopped: given up partway. */
  status: 'ready' | 'solving' | 'done' | 'stopped';
  /** In solving order: cross, four pairs, OLL, PLL. */
  steps: readonly StepTime[];
  /** Time since the first turn. While solving it's read on every frame. */
  elapsed: () => number;
}

export const GROUP_NAMES: Record<StepGroup, string> = { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
export const groupOf = (kind: StepKind): StepGroup => (kind === 'pair' ? 'f2l' : kind);

/** Places of a group's steps: four for F2L, one for the others. */
export const inGroup = (steps: readonly StepTime[], group: StepGroup): number[] =>
  steps.flatMap(({ kind }, i) => (groupOf(kind) === group ? [i] : []));

/** What to call each step aloud. */
export const stepName = (steps: readonly StepTime[], index: number): string =>
  steps[index].kind === 'pair' ? `Pair ${steps.slice(0, index + 1).filter(({ kind }) => kind === 'pair').length}`
    : GROUP_NAMES[groupOf(steps[index].kind)];

/** The unfinished step the solver is on, or -1. */
export const currentStep = ({ status, steps }: SolveSteps): number =>
  status === 'solving' || status === 'stopped' ? steps.findIndex(({ time }) => time === null) : -1;

/** The step being done at a moment of a finished solve. Skipped steps are never it. */
export function stepAt({ steps }: Pick<SolveSteps, 'steps'>, ms: number): number {
  let end = 0;
  let latest = 0;
  for (let i = 0; i < steps.length; i++) {
    const time = steps[i].time ?? 0;
    if (time > 0) latest = i;
    end += time;
    if (time > 0 && ms < end) return i;
  }
  return latest;
}

export const stepStart = ({ steps }: Pick<SolveSteps, 'steps'>, index: number): number =>
  steps.slice(0, index).reduce((sum, { time }) => sum + (time ?? 0), 0);

/** How much of the whole length each step gets, and how much of that is filled. Fractions of the whole, from 0 to 1. */
export interface Shares {
  lengths: number[];
  filled: number[];
}

/**
 * `pace` compares with the usual total: a finished step is as long as it took, the
 * one being done is at least as long as usual, and later ones wait at their usual length.
 * So finishing sooner than usual leaves the end open.
 * `own` gives the whole length to what really happened, for looking back at a solve.
 */
export function shares(data: SolveSteps, fit: 'pace' | 'own' = 'pace', elapsed = data.elapsed()): Shares {
  const now = currentStep(data);
  const before = data.steps.reduce((sum, { time }) => sum + (time ?? 0), 0);
  const spent = now < 0 ? 0 : Math.max(0, elapsed - before);
  const own = fit === 'own';
  const filled = data.steps.map(({ time }, i) => (data.status === 'ready' ? 0 : time ?? (i === now ? spent : 0)));
  const lengths = data.steps.map(({ time, usual }, i) => {
    if (data.status === 'ready') return usual;
    if (time !== null) return time;
    if (data.status === 'done') return 0;
    return own && data.status === 'stopped' ? filled[i] : i === now ? Math.max(usual, spent) : usual;
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  const usual = data.steps.reduce((sum, step) => sum + step.usual, 0);
  const scale = Math.max(1, own ? total : Math.max(total, usual));
  return { lengths: lengths.map((length) => length / scale), filled: filled.map((length) => length / scale) };
}

/** A line the steps are laid along: a circle opened at the top, or a straight bar. All in points. */
export interface Track {
  size: number;
  thickness: number;
  /** Clear space between steps, and the smaller one between the four pairs. */
  gap: number;
  pairGap: number;
  /** True for a ring, whose end needs a gap before its start. */
  closed: boolean;
}

/** Where each step's line runs, not counting its round ends. A step that took no time is a dot. */
export interface Span { from: number; to: number; fill: number }

export function place(kinds: readonly StepKind[], { lengths, filled }: Shares, track: Track): Span[] {
  const gaps = kinds.map((kind, i) => {
    if (i === kinds.length - 1) return track.closed ? track.gap : 0;
    return kind === 'pair' && kinds[i + 1] === 'pair' ? track.pairGap : track.gap;
  });
  const room = track.size - gaps.reduce((a, b) => a + b, 0) - kinds.length * track.thickness;
  let at = track.closed ? gaps[gaps.length - 1] / 2 : 0;
  return kinds.map((_, i) => {
    const from = at + track.thickness / 2;
    const to = from + room * Math.max(0, lengths[i]);
    at = to + track.thickness / 2 + gaps[i];
    return { from, to, fill: from + Math.min(room * Math.max(0, filled[i]), to - from) };
  });
}

/** Where a moment, as a fraction of the whole length, falls on the line. */
export function pointAt(fraction: number, lengths: readonly number[], spans: readonly Span[]): number {
  let left = fraction;
  for (let i = 0; i < spans.length; i++) {
    if (left <= lengths[i]) return spans[i].from + (lengths[i] ? left / lengths[i] : 0) * (spans[i].to - spans[i].from);
    left -= lengths[i];
  }
  return spans.length ? spans[spans.length - 1].to : 0;
}

/** The opposite: which moment a place on the line stands for. Gaps count as the nearer end. */
export function fractionAt(point: number, lengths: readonly number[], spans: readonly Span[]): number {
  let sum = 0;
  for (let i = 0; i < spans.length; i++) {
    const { from, to } = spans[i];
    const next = spans[i + 1];
    if (point <= to || !next || point < (to + next.from) / 2) {
      return sum + lengths[i] * (to > from ? Math.min(1, Math.max(0, (point - from) / (to - from))) : 0);
    }
    sum += lengths[i];
  }
  return sum;
}

/**
 * Where on the line a solve at the usual pace would be by now, going by the step it would be in and how far.
 * Filled past it means ahead, short of it means behind, and the way between them is how much.
 */
export function pacePoint({ steps }: Pick<SolveSteps, 'steps'>, spans: readonly Span[], elapsed: number): number {
  let left = elapsed;
  for (let i = 0; i < steps.length; i++) {
    const { from, to } = spans[i];
    if (left < steps[i].usual) return from + (left / steps[i].usual) * (to - from);
    left -= steps[i].usual;
  }
  return spans[spans.length - 1].to;
}

/** Of the four steps, the one that took the most longer than usual. Null if none did. */
export function slowest(steps: readonly StepTime[]): StepGroup | null {
  let worst: StepGroup | null = null;
  let most = 0;
  for (const group of Object.keys(GROUP_NAMES) as StepGroup[]) {
    const over = inGroup(steps, group).reduce((sum, i) => sum + (steps[i].time ?? 0) - steps[i].usual, 0);
    if (over > most) [worst, most] = [group, over];
  }
  return worst;
}
