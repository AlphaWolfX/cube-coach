/** What to say for a new record: "New best. 47.3." Cut to tenths, like the clock, so it's never better than the real time. */
export function newBest(milliseconds: number): string {
  const tenths = Math.floor(milliseconds / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = (tenths % 600) / 10;
  const words = [minutes ? `${minutes} minute${minutes > 1 ? 's' : ''}` : '', seconds || !minutes ? seconds.toFixed(1) : ''];
  return `New best. ${words.filter(Boolean).join(' ')}.`;
}

/** Beats a minute for turning at an even speed: this many turns in this many seconds. */
export const pace = (turns: number, seconds: number): number => Math.round((turns / seconds) * 60);
