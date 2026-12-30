import { useMemo } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import type { Training } from '../../app/training';
import { kindOf, mixed } from '../../training';
import { DrillPage } from './Drill';
import { standing } from './standing';

/** Every case of a step that's known or being learned, in any order, for as long as they like: `train/practise/pll`. */
export function PractisePage({ params }: PageProps) {
  const training = useApp().training.value;
  return training ? <Mixed training={training} step={params.step} /> : <Page back>{null}</Page>;
}

function Mixed({ training, step }: { training: Training; step: string }) {
  const practice = useMemo(() => training.practise({
    next: mixed(training.catalogue.map(({ id }) => id).filter((id) => kindOf(id) === step && standing(training, id) !== 'new')),
  }), [training, step]);
  return <DrillPage practice={practice} />;
}
