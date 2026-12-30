import { formatResult, formatTime } from '../solve/stats';
import { type Dated, dayOf, hasDate } from './days';

export { formatResult, formatTime };

/** The first is faster than, slower than or the same as the second, going by the times as shown. */
export function formatDifference(ms: number, than: number): string {
  const difference = Math.floor(ms / 10) - Math.floor(than / 10);
  if (!Number.isFinite(difference)) return '';
  if (!difference) return 'the same';
  return `${formatTime(Math.abs(difference) * 10)} ${difference < 0 ? 'faster' : 'slower'}`;
}

/** Whole seconds, for scales, goals and rough times: 45, 1:05. */
export function formatSeconds(ms: number): string {
  const seconds = Math.round(ms / 1_000);
  return seconds < 60 ? String(seconds) : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A change with no more precision than is really known, given that it could be off by `margin`. */
export function formatRough(ms: number, margin: number): string {
  const step = margin >= 1_000 ? 1_000 : margin >= 300 ? 500 : 100;
  return `about ${Number((Math.round(Math.abs(ms) / step) * step / 1_000).toFixed(1))} s`;
}

export const formatDate = (date: Date, options: Intl.DateTimeFormatOptions, locale?: string): string =>
  date.toLocaleDateString(locale, options);

/** Today, Yesterday, Monday, 12 Dec, 12 Dec 2025. Nothing for an imported solve without a date. */
export function formatDay(when: Date | Dated, now: Date, locale?: string): string {
  if (!(when instanceof Date) && !hasDate(when)) return '';
  const date = when instanceof Date ? when : new Date(when.at);
  const ago = dayOf(now) - dayOf(date);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  if (ago > 1 && ago < 7) return formatDate(date, { weekday: 'long' }, locale);
  const year = date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' } as const;
  return formatDate(date, { day: 'numeric', month: 'short', ...year }, locale);
}
