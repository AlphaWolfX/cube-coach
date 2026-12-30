import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import { type ItemId, kindOf } from '../../training';
import { CubeStage } from '../../ui';
import { PairTrainer } from './F2l';

/** One case: `train/case/` and its item, encoded, such as `oll:27` or `f2l:top-front%2Fright-r`. */
export function CasePage({ params }: PageProps) {
  const training = useApp().training.value;
  if (training && kindOf(params.id as ItemId) === 'f2l') return <PairTrainer training={training} item={params.id as ItemId} />;
  const item = training?.catalogue.find(({ id }) => id === params.id);
  return <Page back>{item && <CubeStage label="Your cube" />}</Page>;
}
