import './Train.css';
import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../app/context';
import { Page } from '../app/Pages';
import type { Training } from '../app/training';
import { Button, GROUP_NAMES, type StepGroup, inGroup } from '../ui';
import { CubeSign } from './CubeSign';

/** Today's session, or any one step. */
export function TrainPage() {
  const { training, solving } = useApp();
  const today = training.value;
  const { steps } = solving.usualSteps.value;
  if (!today) return <Page tabs corner={<CubeSign />}>{null}</Page>;
  return (
    <Page tabs corner={<CubeSign />} action={<Button onPress={() => today.start()}>{`Train for ${today.minutes} minutes`}</Button>}>
      <div class="train">
        {(Object.keys(GROUP_NAMES) as StepGroup[]).map((step) => {
          const usual = inGroup(steps, step).reduce((sum, i) => sum + steps[i].usual, 0);
          return (
            <button key={step} type="button" onClick={() => today.open(step)}
              aria-label={`${GROUP_NAMES[step]}${solving.learned.value ? `, usually ${(usual / 1_000).toFixed(1)} seconds` : ''}`}>
              <StepPicture training={today} step={step} />
              <span class="number">{GROUP_NAMES[step]}</span>
              {solving.learned.value && <span class="number second">{(usual / 1_000).toFixed(1)}</span>}
            </button>
          );
        })}
      </div>
    </Page>
  );
}

function StepPicture({ training, step }: { training: Training; step: StepGroup }) {
  const [source, setSource] = useState<string>();
  useEffect(() => { training.picture(step).then(setSource, console.error); }, [training, step]);
  return <img src={source} alt="" style={{ visibility: source ? '' : 'hidden' }} />;
}
