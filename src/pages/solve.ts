import { formatTurn } from '../cube/state';
import type { Library } from '../library';
import type { SolveFlow } from '../solve/flow';
import type { Penalty, Solve } from '../solve/solve';
import { average, best, formatResult, formatTime } from '../solve/stats';
import { $, button, make, show } from './dom';

export function penaltyButtons(library: Library, solve: Solve): HTMLElement {
  const names: [Penalty, string][] = [['', 'No penalty'], ['+2', '+2'], ['DNF', 'DNF']];
  return make('div', '', 'buttons',
    ...names.map(([penalty, name]) => button(name, () => void library.setPenalty(solve.id, penalty), solve.penalty === penalty)),
    button('Delete', () => void library.remove(solve.id)));
}

export function setUpSolvePage(flow: SolveFlow, library: Library): () => void {
  $('skip').addEventListener('click', () => flow.skipScramble());
  $('stop').addEventListener('click', () => flow.stop());
  let ticking = false;

  function tick(): void {
    showClock();
    ticking = flow.phase === 'solving' || flow.inspectionLeft !== null;
    if (ticking) requestAnimationFrame(tick);
  }

  function showClock(): void {
    const left = flow.inspectionLeft;
    if (flow.phase === 'solving') show('clock', formatTime(flow.elapsed));
    else if (left !== null) show('clock', left > 0 ? Math.ceil(left / 1_000) : left > -2_000 ? '+2' : 'DNF');
    else if (flow.phase === 'ready') show('clock', '0.00');
    else show('clock', library.current[0] ? formatResult(library.current[0]) : '0.00');
  }

  function showScramble(): void {
    const { guide, phase } = flow;
    $('scramble').replaceChildren(...(phase === 'scrambling' ? [
      ...guide.todo.filter((turn) => turn.step === null).map((turn) => make('b', formatTurn(turn), 'undo')),
      ...guide.steps.map((turn, step) => {
        const todo = guide.todo.find((other) => other.step === step);
        const next = guide.todo[0]?.step === step;
        return next ? make('b', formatTurn(todo!), 'next') : make('span', formatTurn(todo ?? turn), todo ? '' : 'done');
      }),
    ] : []));
    show('instruction', {
      'no-cube': 'Connect your cube to start.',
      preparing: flow.problem || 'Making a scramble…',
      scrambling: guide.wrong ? 'Wrong turn. Do the red turns to get back.' : 'Scramble: white up, green facing you.',
      ready: 'Ready. The timer starts on your first turn.',
      solving: 'Solving',
    }[phase]);
  }

  return () => {
    const solves = library.current;
    const last = solves[0];
    $('page-solve').dataset.phase = flow.phase;
    showScramble();
    showClock();
    $('skip').hidden = flow.phase !== 'scrambling';
    $('stop').hidden = flow.phase !== 'solving';
    $('last').replaceChildren(...(last && (flow.phase === 'scrambling' || flow.phase === 'preparing') ? [
      make('p', `${last.turns} turns, ${((last.turns * 1_000) / Math.max(1, last.time)).toFixed(1)} a second`, 'hint'),
      penaltyButtons(library, last),
    ] : []));

    const today = new Date().toDateString();
    show('best', formatTime(best(solves)));
    show('ao5', formatTime(average(solves, 5)));
    show('ao12', formatTime(average(solves, 12)));
    show('today', solves.filter((solve) => new Date(solve.at).toDateString() === today).length);

    $('unsaved').hidden = library.unsaved.length === 0;
    if (!ticking) tick();
  };
}
