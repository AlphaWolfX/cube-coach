import { dayOf } from './days';
import { dice } from './random';
import type { Skill } from './skill';
import { median, nextTarget } from './targets';
import type { ItemId, Notes } from './types';

/** What the solver wants: an average time, or to know every case of a set. */
export type Aim = { kind: 'average'; ms: number } | { kind: 'learn'; set: 'oll' | 'pll' };

const KIND = 'aim';

/** One aim of each kind, so choosing a new time replaces the old one. */
export const saveAim = (notes: Notes, aim: Aim) =>
  notes.saveNote(KIND, aim, aim.kind === 'average' ? 'aim-average' : `aim-learn-${aim.set}`);

export const loadAims = async (notes: Notes): Promise<Aim[]> => (await notes.notes<Aim>(KIND)).map(({ data }) => data);

const WINDOW_DAYS = 42;
const ENOUGH = { days: 8, solves: 40, span: 21 };
/** Only call it progress if nearly every way of picking the days again shows it. */
const SURE = 0.9;
/** Bad news has to be surer still. */
const SURE_SLOWER = 0.97;
const TRIES = 100;
/** A date further off than this is a guess. */
const FARTHEST_WEEKS = 26;

/** The time to aim for next on the way to a goal, and how far along the whole way is, from 0 to 1. */
export function wayTo(goalMs: number, averageMs: number, startMs: number): { next: number; share: number } {
  const share = averageMs <= goalMs ? 1 : startMs <= averageMs ? 0 : Math.log(startMs / averageMs) / Math.log(startMs / goalMs);
  return { next: Math.max(goalMs, nextTarget(averageMs)), share };
}

/**
 * early: too little to say. holding: no clear change. gaining: getting faster, with a range of
 * weeks until the next target if that's near enough to say.
 */
export type Pace = { kind: 'early' } | { kind: 'holding' } | { kind: 'slower' } | { kind: 'gaining'; weeks: readonly [number, number] | null };

/** How fast the solver is getting faster: the middle slope between days, on a scale of proportions. */
function weeklyGain(days: readonly (readonly [number, number])[]): number {
  const slopes = days.flatMap(([day, log], i) => days.slice(i + 1).flatMap(([other, theirs]) =>
    (other === day ? [] : [(theirs - log) / (other - day)])));
  return slopes.length ? -7 * median(slopes) : 0;
}

/** Looks at the last six weeks. The same solves always give the same answer. */
export function pace(solves: readonly { at: string; time: number }[], averageMs: number, targetMs: number, now: string | number | Date): Pace {
  const today = dayOf(now);
  const byDay = new Map<number, number[]>();
  for (const { at, time } of solves) {
    const day = dayOf(at);
    if (day <= today && day > today - WINDOW_DAYS) byDay.set(day, [...(byDay.get(day) ?? []), Math.log(time)]);
  }
  const days = [...byDay].map(([day, logs]) => [day, median(logs)] as const).sort(([a], [b]) => a - b);
  const count = [...byDay.values()].reduce((sum, logs) => sum + logs.length, 0);
  if (days.length < ENOUGH.days || count < ENOUGH.solves || days[days.length - 1][0] - days[0][0] < ENOUGH.span) return { kind: 'early' };

  const random = dice(0);
  const gains = Array.from({ length: TRIES }, () =>
    weeklyGain(days.map(() => days[Math.floor(random() * days.length)]).sort(([a], [b]) => a - b))).sort((a, b) => a - b);
  const faster = gains.filter((gain) => gain > 0).length;
  if (faster <= (1 - SURE_SLOWER) * TRIES) return { kind: 'slower' };
  if (faster < SURE * TRIES) return { kind: 'holding' };

  const toGo = Math.log(averageMs / targetMs);
  const weeks = [0.8, 0.2].map((q) => Math.max(1, Math.round(toGo / gains[Math.floor(q * TRIES)])));
  return { kind: 'gaining', weeks: weeks[1] <= FARTHEST_WEEKS ? [weeks[0], weeks[1]] : null };
}

export function paceText(pace: Pace, averageMs: number): string {
  if (pace.kind === 'early') return '';
  if (pace.kind === 'holding') return `Holding at ${Math.round(averageMs / 1000)}.`;
  if (pace.kind === 'slower') return 'A little slower lately.';
  const weeks = weeksText(pace);
  return weeks ? `${weeks[0].toUpperCase()}${weeks.slice(1)} away.` : 'Slowly getting faster.';
}

/** How long the target will take, or null if that can't be said. */
export function weeksText(pace: Pace): string | null {
  if (pace.kind !== 'gaining' || !pace.weeks) return null;
  const [soon, late] = pace.weeks;
  return `${soon === late ? `about ${soon}` : `${soon} to ${late}`} week${late === 1 ? '' : 's'}`;
}

/** Days for one case at the very best: it has to go right on the third day after. */
const FASTEST_DAYS = 3;

/** How many of a set are solid, and about how many weeks the rest will take; null until two were learned lately. */
export function learning(items: readonly ItemId[], skills: ReadonlyMap<ItemId, Skill>, now: string | number | Date): { solid: number; total: number; weeks: number | null } {
  const today = dayOf(now);
  const all = items.map((item) => skills.get(item));
  const solid = all.filter((skill) => skill?.state === 'known' || skill?.state === 'slow').length;
  const learned = all.flatMap((skill) => skill?.learnedOn ?? []).filter((day) => day > today - WINDOW_DAYS);
  const daysEach = Math.max(FASTEST_DAYS, (today - Math.min(...learned) + FASTEST_DAYS) / learned.length);
  const weeks = learned.length >= 2 ? Math.ceil(((items.length - solid) * daysEach) / 7) : null;
  return { solid, total: items.length, weeks };
}

export function learningText({ solid, total, weeks }: ReturnType<typeof learning>): string {
  if (solid === total) return `All ${total}.`;
  return `${solid} of ${total}${weeks === null ? '' : `, about ${weeks} week${weeks === 1 ? '' : 's'} to go`}.`;
}
