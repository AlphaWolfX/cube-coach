/**
 * The one description of a solve's steps that both the ring and the bar draw.
 * All times are milliseconds.
 */
export type StepKind = 'cross' | 'pair' | 'oll' | 'pll' | 'mistake';
/** The four names people time themselves by: F2L is all the pairs together. */
export type StepGroup = 'cross' | 'f2l' | 'oll' | 'pll';
/** What a finished solve's time went into: the four, and all its mistakes together. */
export type Portion = StepGroup | 'mistake';

export interface StepTime {
  kind: StepKind;
  /** How long this step usually takes this solver. 0 for a mistake. */
  usual: number;
  /** How long it took: 0 if it was skipped, null until it's finished. */
  time: number | null;
  /** How much of `time` nothing was turned: before its first turn, and stopping on the way. */
  thinking?: number;
}

export interface SolveSteps {
  /** ready: before the first turn. solving: the first unfinished step is filling. stopped: given up partway. */
  status: 'ready' | 'solving' | 'done' | 'stopped';
  /** In solving order: cross, four pairs, OLL, PLL. Whatever had to be done again is a mistake among them, where it happened. */
  steps: readonly StepTime[];
  /** Time since the first turn. While solving it's read on every frame. */
  elapsed: () => number;
}

export const GROUP_NAMES: Record<StepGroup, string> = { cross: 'Cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };
export const PORTIONS: readonly Portion[] = [...(Object.keys(GROUP_NAMES) as StepGroup[]), 'mistake'];
export const groupOf = (kind: StepKind): Portion => (kind === 'pair' ? 'f2l' : kind);

/** Places of a group's steps: four for F2L, one for the others. As many as there were mistakes. */
export const inGroup = (steps: readonly StepTime[], group: Portion): number[] =>
  steps.flatMap(({ kind }, i) => (groupOf(kind) === group ? [i] : []));

/** What to call each step aloud. */
export function stepName(steps: readonly StepTime[], index: number): string {
  const group = groupOf(steps[index].kind);
  return group === 'f2l' ? `Pair ${steps.slice(0, index + 1).filter(({ kind }) => kind === 'pair').length}` : group === 'mistake' ? 'Mistake' : GROUP_NAMES[group];
}

/** The unfinished step the solver is on, or -1. */
export const currentStep = ({ status, steps }: SolveSteps): number =>
  status === 'solving' || status === 'stopped' ? steps.findIndex(({ time }) => time === null) : -1;

/** The step being done at a moment of a solve that's over, also the one it was given up in. Skipped steps are never it. */
export function stepAt({ steps }: Pick<SolveSteps, 'steps'>, ms: number): number {
  let end = 0;
  let latest = 0;
  for (let i = 0; i < steps.length; i++) {
    const time = steps[i].time ?? 0;
    if (time > 0) latest = i;
    end += time;
    if (time > 0 && ms < end) return i;
  }
  const cut = steps.findIndex(({ time }) => time === null);
  return cut >= 0 ? cut : latest;
}

export const stepStart = ({ steps }: Pick<SolveSteps, 'steps'>, index: number): number =>
  steps.slice(0, index).reduce((sum, { time }) => sum + (time ?? 0), 0);

/** How much of the whole length each step gets, and how much of that is filled. Fractions of the whole, from 0 to 1. */
export interface Shares {
  lengths: number[];
  filled: number[];
}

/**
 * A finished step is as long as it took, the one being done is at least as long as usual, and later ones wait at
 * their usual length. Together they're always the whole length: whoever is sooner than usual gives every part more room.
 * `own` leaves out what a solve that was given up never got to. `named` gives every step the room its name needs, whatever it took.
 */
export type Fit = 'pace' | 'own' | 'named';
/** A word needs more than a number. */
const NAME_ROOM: Record<StepKind, number> = { cross: 1.45, pair: 1, oll: 1.25, pll: 1.25, mistake: 0.8 };
export function shares(data: SolveSteps, fit: Fit = 'pace', elapsed = data.elapsed()): Shares {
  if (fit === 'named') {
    const rooms = data.steps.map(({ kind }) => NAME_ROOM[kind]);
    const all = rooms.reduce((a, b) => a + b, 0);
    return { lengths: rooms.map((room) => room / all), filled: rooms.map((room, i) => (data.steps[i].time === null ? 0 : room / all)) };
  }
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
  const scale = Math.max(1, total);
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

/** Of the four steps, the one that took the most longer than usual, or the mistakes, if they cost more than that. Null if none did. */
export function slowest(steps: readonly StepTime[]): Portion | null {
  let worst: Portion | null = null;
  let most = 0;
  for (const group of PORTIONS) {
    const over = inGroup(steps, group).reduce((sum, i) => sum + (steps[i].time ?? 0) - steps[i].usual, 0);
    if (over > most) [worst, most] = [group, over];
  }
  return worst;
}

/** A solve that was given up, without the steps it never got to. A finished one as it is. */
export function reached(data: SolveSteps): SolveSteps {
  if (data.status !== 'stopped') return data;
  const now = currentStep(data);
  const spent = data.steps.reduce((sum, { time }) => sum + (time ?? 0), 0);
  // One that had only just begun has nothing to show.
  return { ...data, steps: data.steps.slice(0, Math.max(1, data.elapsed() - spent < 100 ? now : now + 1)) };
}

/** Tenths of a second, cut like the clock, so a step never seems to take longer than it did. */
export const cutTenths = (ms: number): string => (Math.floor(ms / 100) / 10).toFixed(1);

/** The mistake that cost the most, or the one that ended the solve. -1 without one. */
export const worstMistake = (steps: readonly StepTime[]): number => {
  const cost = (i: number) => steps[i].time ?? Infinity;
  return inGroup(steps, 'mistake').reduce((worst, i) => (worst < 0 || cost(i) > cost(worst) ? i : worst), -1);
};

/** One of the four steps, as it's written beside it. One that wasn't finished has the time it had taken by `elapsed`. */
export function groupTime(steps: readonly StepTime[], group: Portion, elapsed: number): { text: string | null; spoken: string } {
  const times = inGroup(steps, group).map((i) => steps[i].time);
  if (!times.length) return { text: null, spoken: 'not reached' };
  const spent = steps.reduce((sum, { time }) => sum + (time ?? 0), 0);
  const isCut = times.includes(null) || (group === 'f2l' && times.length < 4);
  const ms = times.reduce<number>((sum, time) => sum + (time ?? 0), 0) + (times.includes(null) ? Math.max(0, elapsed - spent) : 0);
  // Tenths of a second mean nothing in a step this long, and there's no room for them beside the ring.
  const text = ms ? (ms < 100_000 ? cutTenths(ms) : String(Math.floor(ms / 1_000))) : 'Skip';
  return { text, spoken: !ms ? 'skipped' : isCut ? `${text} seconds, not finished` : `${text} seconds` };
}

/** The middle of a group's sections, as a fraction of the way along the line. For mistakes, of the worst. */
export function middleOf(steps: readonly StepTime[], group: Portion, spans: readonly Span[], track: Track): number {
  const own = (group === 'mistake' ? [worstMistake(steps)] : inGroup(steps, group)).map((i) => spans[i]);
  return (own[0].from + own[own.length - 1].to) / 2 / track.size;
}

export interface Box { width: number; height: number }
/** The middle of a box, from the middle of a circle. */
export interface Spot { x: number; y: number }

/** Clear space between two boxes around a circle. */
const APART = 6;
const TURN = 2 * Math.PI;

/** How near a box of this size can come to the middle at this angle, clockwise from the top, and stay outside the circle. */
function outside(angle: number, { width, height }: Box, radius: number): Spot {
  const [x, y] = [Math.sin(angle), -Math.cos(angle)];
  let [near, far] = [0, radius + width + height];
  for (let i = 0; i < 24; i++) {
    const at = (near + far) / 2;
    const gap = Math.hypot(Math.max(0, Math.abs(x * at) - width / 2), Math.max(0, Math.abs(y * at) - height / 2));
    if (gap < radius) near = at;
    else far = at;
  }
  return { x: x * far, y: y * far };
}

/**
 * Stands boxes around a circle, each beside the point it's about: a fraction of the way round, in order. Any that
 * would touch make room for each other, both the same.
 */
export function standAround(points: readonly number[], boxes: readonly Box[], radius: number): Spot[] {
  const angles = points.map((point) => point * TURN);
  let spots = angles.map((angle, i) => outside(angle, boxes[i], radius));
  for (let round = 0; round < 180; round++) {
    let isClear = true;
    angles.forEach((_, i) => {
      const next = (i + 1) % angles.length;
      if (next === i) return;
      const [a, b] = [spots[i], spots[next]];
      const [across, along] = [Math.abs(a.x - b.x) - (boxes[i].width + boxes[next].width) / 2, Math.abs(a.y - b.y) - (boxes[i].height + boxes[next].height) / 2];
      if (Math.max(across, along) >= APART) return;
      isClear = false;
      angles[i] -= TURN / 720;
      angles[next] += TURN / 720;
    });
    if (isClear) break;
    spots = angles.map((angle, i) => outside(angle, boxes[i], radius));
  }
  return spots;
}
