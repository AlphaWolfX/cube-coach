import type { Cues } from '../cues';
import { SITE, Updates, phoneAround, phoneShelf, siteAt } from '../updates';
import type { CubeLink } from './link';
import type { Solving } from './solving';

/** The tabs and Settings. Anywhere deeper, they're in the middle of something. */
const CALM_PLACES = ['', '#/', '#/solve', '#/train', '#/progress', '#/settings'];
export const RESTART_AT = 'restart-at';
/** After the page is there, so that looking for a newer one doesn't slow down the start. */
const FIRST_LOOK_MS = 1_500;

export interface Watched {
  link: Pick<CubeLink, 'status' | 'disconnect' | 'findAgain'>;
  solving: Pick<Solving, 'phase' | 'finished' | 'isCoached' | 'scramble' | 'turns'>;
  cues: Pick<Cues, 'isTalking' | 'hush'>;
  /** Solves are being read or reviewed, or something is being written. */
  isBusy?: () => boolean;
}

/**
 * Nothing that starting the page anew would take away: no solve or result, no scramble begun, no practice, no sheet, nothing being said,
 * and nothing being worked out or written behind it.
 */
export const isCalm = ({ solving, cues, isBusy }: Pick<Watched, 'solving' | 'cues' | 'isBusy'>, page: Pick<Location, 'hash'> = location, sheet: () => unknown = () => document.querySelector('dialog[open]')): boolean =>
  CALM_PLACES.includes(page.hash)
  && !sheet()
  && !['ready', 'solving', 'own'].includes(solving.phase.peek())
  && !solving.finished.peek() && !solving.isCoached.peek()
  && solving.scramble.peek().done === 0 && !solving.turns.peek().some(({ wrong }) => wrong)
  && !cues.isTalking
  && !isBusy?.();

/** The tab that a page which started anew goes back to, once. */
export function placeToReturnTo(storage: Pick<Storage, 'getItem' | 'removeItem'> & Partial<Pick<Storage, 'setItem'>> = sessionStorage): string | null {
  const place = storage.getItem(RESTART_AT);
  storage.removeItem(RESTART_AT);
  // For whoever keeps track of how this version came.
  if (place !== null) storage.setItem?.(`${RESTART_AT}-done`, '1');
  return place !== null && CALM_PLACES.includes(place) ? place : null;
}

/**
 * In the installed app: tells the app around it that the page is there, and looks for a newer web part when the app
 * opens and whenever it comes back to the front. With a pretend cube it doesn't look.
 */
export function watchForUpdates(watched: Watched, { look = true } = {}): Updates {
  const updates = new Updates({
    made: __MADE__,
    site: siteAt(SITE),
    own: siteAt('./'),
    shelf: phoneShelf(),
    around: phoneAround(),
    isCalm: () => isCalm(watched),
    letGo: async () => {
      sessionStorage.setItem(RESTART_AT, location.hash);
      watched.cues.hush();
      // As closing the app would: the page that starts anew finds the cube again by itself.
      if (watched.link.status.peek() !== 'off') await watched.link.disconnect();
    },
    takeBack: async () => {
      sessionStorage.removeItem(RESTART_AT);
      await watched.link.findAgain();
    },
  });
  // The page is there once a frame was drawn. Out of sight none is, so then a moment after it was built.
  let isTold = false;
  const drawn = () => {
    if (isTold || !document.getElementById('app')?.childElementCount) return;
    isTold = true;
    void updates.drawn();
  };
  requestAnimationFrame(() => requestAnimationFrame(drawn));
  setTimeout(drawn, 1_000);
  if (!look) return updates;
  setTimeout(() => { void updates.cameBack(); }, FIRST_LOOK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void updates.cameBack(); });
  return updates;
}
