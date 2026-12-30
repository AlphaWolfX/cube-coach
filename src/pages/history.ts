import type { Library } from '../library';
import type { Solve } from '../solve/solve';
import { formatResult, formatTime } from '../solve/stats';
import { KEEP_DELETED_MS } from '../storage/store';
import { $, button, make, plural } from './dom';
import { penaltyButtons } from './solve';

const PAGE = 100;
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function setUpHistoryPage(library: Library): () => void {
  let shown = PAGE;
  let open: string | null = null;

  function row(solve: Solve): HTMLElement {
    const details = make('details', '', '',
      make('summary', '', '', make('b', formatResult(solve)), make('span', when(solve.at))));
    const fill = () => {
      if (details.childElementCount > 1) return;
      details.append(
        make('p', solve.scramble, 'moves'),
        make('p', `${plural(solve.turns, 'turn')} · ${(solve.turns / Math.max(0.001, solve.time / 1_000)).toFixed(1)} a second · `
          + `${formatTime(solve.thinking)} s before the first turn`, 'hint'),
        penaltyButtons(library, solve));
    };
    details.open = open === solve.id;
    if (details.open) fill();
    details.addEventListener('toggle', () => {
      if (details.open) { open = solve.id; fill(); } else if (open === solve.id) open = null;
    });
    return details;
  }

  const update = () => {
    if ($('page-history').hidden) return;
    const solves = library.current;
    const recent = library.solves.filter(({ deletedAt }) => deletedAt !== null && Date.now() - deletedAt < KEEP_DELETED_MS);
    $('history').replaceChildren(
      make('p', solves.length ? plural(solves.length, 'solve') : 'No solves yet.', 'hint'),
      ...solves.slice(0, shown).map(row),
      ...(solves.length > shown ? [button('Show more', () => { shown += PAGE; update(); })] : []),
      ...(recent.length ? [
        make('h2', 'Deleted'),
        make('p', 'Kept for 30 days.', 'hint'),
        ...recent.map((solve) => make('div', '', 'deleted',
          make('span', `${formatResult(solve)} · ${when(solve.at)}`), button('Bring back', () => void library.bringBack(solve.id)))),
      ] : []));
  };
  return update;
}
