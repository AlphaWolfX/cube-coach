import type { Route } from '../app/router';
import { BetterPage } from './Better';
import { ProgressPage } from './Progress';
import { AlgorithmsPage } from './progress/Algorithms';
import { ReviewPage } from './Review';
import { SettingsPage } from './Settings';
import { GesturesPage } from './settings/Gestures';
import { SolvePage } from './Solve';
import { TrainPage } from './Train';
import { CasePage } from './train/Case';
import { OllPage, PllPage } from './train/Cases';
import { CrossPage } from './train/Cross';
import { F2lPage } from './train/F2l';
import { PractisePage } from './train/Practise';
import { SessionPage } from './train/Session';

export const HOME = 'solve';

/** Every page. To add one, add a line: its path, what it's called, and what draws it. */
export const ROUTES: readonly Route[] = [
  { path: 'solve', name: 'Solve', page: SolvePage, tab: true },
  { path: 'train', name: 'Train', page: TrainPage, tab: true },
  { path: 'progress', name: 'Progress', page: ProgressPage, tab: true },
  { path: 'train/session', name: 'Today', page: SessionPage, under: 'train' },
  { path: 'train/cross', name: 'Cross', page: CrossPage, under: 'train' },
  { path: 'train/f2l', name: 'F2L', page: F2lPage, under: 'train' },
  { path: 'train/oll', name: 'OLL', page: OllPage, under: 'train' },
  { path: 'train/pll', name: 'PLL', page: PllPage, under: 'train' },
  { path: 'train/practise/:step', name: 'Practice', page: PractisePage, under: 'train' },
  { path: 'train/case/:id', name: 'Case', page: CasePage, under: 'train' },
  { path: 'progress/algorithms', name: 'Algorithms', page: AlgorithmsPage, under: 'progress' },
  { path: 'review/:solve', name: 'Review', page: ReviewPage, under: 'progress' },
  { path: 'better/:step', name: 'A better way', page: BetterPage, under: 'progress' },
  { path: 'settings', name: 'Settings', page: SettingsPage, under: 'solve' },
  { path: 'settings/gestures', name: 'Gestures', page: GesturesPage, under: 'settings' },
];
