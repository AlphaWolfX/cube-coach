import type { ComponentChildren } from 'preact';

/** One set, drawn on a 24 grid with a 1.75 line and round ends. */
const DRAWINGS = {
  // Tabs
  cube: <><path d="M12 3.2 19.6 7.5v9L12 20.8 4.4 16.5v-9z" /><path d="M4.6 7.6 12 11.8l7.4-4.2M12 11.8v8.8" /></>,
  train: <><circle cx="12" cy="12" r="8.6" /><circle cx="12" cy="12" r="4.4" /><circle cx="12" cy="12" r=".5" fill="currentColor" /></>,
  progress: <path d="M5 20v-6M12 20v-11M19 20V4" />,

  // Getting around
  back: <path d="m14.5 5-7 7 7 7" />,
  forward: <path d="m9.5 5 7 7-7 7" />,
  close: <path d="m6.5 6.5 11 11m0-11-11 11" />,
  more: <g fill="currentColor" stroke-width=".8"><circle cx="5.5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18.5" cy="12" r="1.2" /></g>,
  settings: <><path d="M4 7.5h8.6M17.4 7.5H20M4 16.5h2.6M11.4 16.5H20" /><circle cx="15" cy="7.5" r="2.4" /><circle cx="9" cy="16.5" r="2.4" /></>,
  check: <path d="m5 12.6 4.6 4.6L19 7.4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,

  // Replays and drills
  play: <path d="M8 5.6v12.8L18.4 12z" fill="currentColor" />,
  pause: <path d="M8.5 6v12M15.5 6v12" stroke-width="3.2" />,
  previous: <path d="m15.5 6-6 6 6 6M6.5 6.5v11" />,
  next: <path d="m8.5 6 6 6-6 6M17.5 6.5v11" />,
  again: <><path d="M19.4 12.6a7.4 7.4 0 1 1-2.1-5.8l2.1 2.1" /><path d="M19.6 4.6v4.5h-4.5" /></>,
  recentre: <><path d="m12 8 3.5 2v4L12 16l-3.5-2v-4zM8.7 10.1l3.3 1.9 3.3-1.9M12 12v3.8" /><path d="M20.2 12a8.2 8.2 0 1 1-2.6-6l2.2 2" /><path d="M19.9 3.8V8h-4.2" /></>,
  undo: <><path d="M4.8 9.2h9a5.2 5.2 0 0 1 0 10.4H9" /><path d="M8.8 5.2 4.8 9.2l4 4" /></>,
  hint: <><path d="M9.2 16.4c-.2-1.2-.9-1.9-1.6-2.8a5.7 5.7 0 1 1 8.8 0c-.7.9-1.4 1.6-1.6 2.8z" /><path d="M10 20h4" /></>,
  look: <><path d="M2.9 12S6.2 6 12 6s9.1 6 9.1 6-3.3 6-9.1 6-9.1-6-9.1-6z" /><circle cx="12" cy="12" r="2.6" /></>,
  blind: <><path d="M5.7 7.9C3.9 9.8 2.9 12 2.9 12S6.2 18 12 18c1.6 0 3-.5 4.2-1.1M9.6 6.3A8 8 0 0 1 12 6c5.8 0 9.1 6 9.1 6s-.8 1.5-2.2 3" /><path d="m4.5 4.5 15 15" /></>,
  time: <><circle cx="12" cy="13" r="7.6" /><path d="M12 9v4l2.6 1.6M9.6 2.9h4.8" /></>,

  // Settings
  goal: <path d="M5.5 20.5V4.2M5.5 5c4-2 7 2 13 0v8.6c-6 2-9-2-13 0" />,
  sound: <><path d="M4 9.6v4.8h3.2l4.3 3.6V6L7.2 9.6z" /><path d="M15 9.2a4 4 0 0 1 0 5.6M17.7 6.5a7.8 7.8 0 0 1 0 11" /></>,
  vibration: <><rect x="8" y="4" width="8" height="16" rx="2" /><path d="M4.6 9v6M19.4 9v6" /></>,
  voice: <><path d="M20 11.2c0 3.9-3.6 6.9-8 6.9-1 0-2-.2-2.9-.5L5 19.3l1-3.3a6.3 6.3 0 0 1-2-4.8c0-3.8 3.6-6.9 8-6.9s8 3.1 8 6.9Z" /><path d="M9 11.2h.01M12 11.2h.01M15 11.2h.01" /></>,
  hand: <path d="M8 13.6V6.4a1.5 1.5 0 0 1 3 0v4.8-6.5a1.5 1.5 0 0 1 3 0v6.5-5a1.5 1.5 0 0 1 3 0v8.2c0 3.5-2.3 6-5.6 6-2.4 0-3.9-1-5.1-3l-2.6-4.4a1.5 1.5 0 0 1 2.5-1.6z" />,
  backup: <><path d="M7.2 18.5a4.2 4.2 0 0 1-.5-8.4 5.5 5.5 0 0 1 10.7 1.1 3.7 3.7 0 0 1-.4 7.3" /><path d="M12 20v-7M9.3 15.5 12 12.8l2.7 2.7" /></>,
  centre: <><path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" /><circle cx="12" cy="12" r="1.8" /></>,
  share: <><path d="M12 14.5V3.8M8.3 7.3 12 3.6l3.7 3.7" /><path d="M8 10.5H6.5a1.5 1.5 0 0 0-1.5 1.5v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16" /></>,
  import: <><path d="M12 3.8v10.7M8.3 11 12 14.7l3.7-3.7" /><path d="M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4" /></>,
  delete: <path d="M4.5 6.8h15M9.3 6.5V4.2h5.4v2.3M6.5 6.8l.8 12.2a1.2 1.2 0 0 0 1.2 1.1h7a1.2 1.2 0 0 0 1.2-1.1l.8-12.2M10.2 10.5v6M13.8 10.5v6" />,
  ring: <path d="M13.5 3.6a8.5 8.5 0 0 1 5.3 13.5M16.7 19.1A8.5 8.5 0 0 1 4.1 9M5.5 6.5a8.5 8.5 0 0 1 5-2.9" />,
  bar: <path d="M3.5 12h4M11 12h5M19.5 12h1" />,
  arrow: <path d="M4.5 18.5c0-7 4-11 13.5-11M14 3.6l4.2 3.9-4.2 3.9" />,
} satisfies Record<string, ComponentChildren>;

export type IconName = keyof typeof DRAWINGS;
export const ICONS = Object.keys(DRAWINGS) as IconName[];

/** Decoration only: whatever it's on says its name aloud. */
export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{DRAWINGS[name]}</svg>
  );
}

/** The cube's battery. Under 15% it's red. */
export function Battery({ percent }: { percent: number }) {
  return (
    <svg class={percent < 15 ? 'red' : ''} width="28" height="14" viewBox="0 0 28 14" fill="none" aria-hidden="true">
      <rect x=".75" y=".75" width="23.5" height="12.5" rx="4" stroke="currentColor" stroke-opacity=".5" stroke-width="1.5" />
      <path d="M26 5v4c.8-.3 1.3-1.1 1.3-2S26.8 5.3 26 5z" fill="currentColor" fill-opacity=".5" />
      <rect x="2.5" y="2.5" width={Math.max(2.5, 20 * Math.min(1, percent / 100))} height="9" rx="2.3" fill="currentColor" />
    </svg>
  );
}
