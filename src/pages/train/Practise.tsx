import { useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import type { Training } from '../../app/training';
import { formatSeconds } from '../../progress';
import { kindOf, mixed } from '../../training';
import { Trainer } from '../coach/Trainer';
import { RunPage } from './Run';
import { standing } from './standing';

/** The OLLs or PLLs that cost the most against the target: `train/practise/pll`. */
export function PractisePage({ params }: PageProps) {
  const training = useApp().training.value;
  if (!training) return <Page back>{null}</Page>;
  const step = params.step as 'oll' | 'pll';
  return <RunPage key={step} training={training} step={step} otherwise={() => <Mixed training={training} step={step} />} />;
}

/** Every case that's known or being learned, in any order, for as long as they like. Before there is one, the first to learn. */
function Mixed({ training, step }: { training: Training; step: 'oll' | 'pll' }) {
  const coached = useMemo(() => {
    const cases = training.catalogue.map(({ id }) => id).filter((id) => kindOf(id) === step);
    const begun = cases.filter((id) => standing(training, id) !== 'new');
    return begun.length ? training.practise({ next: mixed(begun) }) : training.learn(cases[0]);
  }, [training, step]);
  const { hasSolves, goal } = training;
  return <Trainer coached={coached} why={hasSolves ? `These are fast enough for ${formatSeconds(goal)}. Keep them fresh.` : ''} />;
}
