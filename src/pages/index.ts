import type { Route } from '../app/router';
import { ProgressPage } from './Progress';
import { ReviewPage } from './Review';
import { SettingsPage } from './Settings';
import { SolvePage } from './Solve';
import { TrainPage } from './Train';

export const HOME = 'solve';

/** Every page. To add one, add a line: its path, and what draws it. */
export const ROUTES: readonly Route[] = [
  { path: 'solve', page: SolvePage, tab: true },
  { path: 'train', page: TrainPage, tab: true },
  { path: 'progress', page: ProgressPage, tab: true },
  { path: 'review/:solve', page: ReviewPage, under: 'progress' },
  { path: 'settings', page: SettingsPage, under: 'solve' },
];
