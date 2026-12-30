import { Page } from '../app/Pages';
import { CubeStage } from '../ui';
import { CubeSign } from './CubeSign';

/** Stands in until the coaches are here. */
export function TrainPage() {
  return (
    <Page tabs corner={<CubeSign />}>
      <CubeStage label="Your cube" />
      <p class="body second centre" style={{ margin: 'auto 0' }}>Practice is on its way.</p>
    </Page>
  );
}
