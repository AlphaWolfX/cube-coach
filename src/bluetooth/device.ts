/** What this runs on, for advice that only fits there. */
const agent = (): string => (typeof navigator === 'undefined' ? '' : navigator.userAgent);

/** An iPad says it's a Mac, but no Mac has a touch screen. */
export const isPhone = (): boolean => /iPhone|iPad|Android/i.test(agent()) || (/Macintosh/.test(agent()) && navigator.maxTouchPoints > 1);
export const isWindows = (): boolean => /Windows/.test(agent());
