import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import { CubeStage } from '../../ui';

/** One case: `train/case/` and its item, encoded, such as `oll:27` or `f2l:top-front%2Fright-r`. */
export function CasePage({ params }: PageProps) {
  const item = useApp().training.value?.catalogue.find(({ id }) => id === params.id);
  return <Page back>{item && <CubeStage label="Your cube" />}</Page>;
}
