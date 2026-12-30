import type { Route } from '../app/router';
import { ProgressPage } from './Progress';
import { ReviewPage } from './Review';
import { SettingsPage } from './Settings';
import { SolvePage } from './Solve';
import { TrainPage } from './Train';

export const HOME = 'solve';

/** Every page. To add one, add a line: its path, what it's called, and what draws it. */
export const ROUTES: readonly Route[] = [
  { path: 'solve', name: 'Solve', page: SolvePage, tab: true },
  { path: 'train', name: 'Train', page: TrainPage, tab: true },
  { path: 'progress', name: 'Progress', page: ProgressPage, tab: true },
  { path: 'review/:solve', name: 'Review', page: ReviewPage, under: 'progress' },
  { path: 'settings', name: 'Settings', page: SettingsPage, under: 'solve' },
];
