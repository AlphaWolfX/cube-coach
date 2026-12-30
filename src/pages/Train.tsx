import './Train.css';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import { SOLVING_HOLD } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { caseOf, readyState } from '../lastlayer';
import { Button, GROUP_NAMES, type StepGroup } from '../ui';
import type { Still } from '../view3d';
import { CubeSign } from './CubeSign';
import { tenths, usualFor } from './numbers';
import { StillCube } from './StillCube';

/** The cube with only the pieces of a step in colour. */
const PICTURES: Record<StepGroup, Still> = {
  cross: { state: SOLVED, highlight: { pieces: ['U', 'UF', 'UR', 'UB', 'UL', 'F', 'R', 'B', 'L'] } },
  f2l: { state: SOLVED, hold: SOLVING_HOLD, highlight: { pieces: ['F', 'L', 'FL', 'UFL'] } },
  oll: { state: readyState(caseOf('OLL 27')), hold: SOLVING_HOLD, highlight: { colour: 'D' } },
  pll: { state: readyState(caseOf('T')), hold: SOLVING_HOLD, highlight: { pieces: ['D', 'DF', 'DR', 'DB', 'DL', 'DFR', 'DRB', 'DBL', 'DLF'] } },
};

/** Today's session, or any one step. */
export function TrainPage() {
  const { training, progress } = useApp();
  const router = useRouter();
  const today = training.value;
  const pace = progress.pace.value;
  const known = progress.usual.value !== null;
  if (!today) return <Page tabs corner={<CubeSign />}>{null}</Page>;
  return (
    <Page tabs corner={<CubeSign />} action={<Button onPress={() => router.go('train/session')}>{today.isUnderWay ? 'Carry on' : `Train for ${today.minutes.value} minutes`}</Button>}>
      <div class="train">
        {(Object.keys(GROUP_NAMES) as StepGroup[]).map((step) => {
          const usual = tenths(usualFor(pace, step));
          return (
            <button key={step} type="button" onClick={() => router.go(`train/${step}`)}
              aria-label={`${GROUP_NAMES[step]}${known ? `, usually ${usual} seconds` : ''}`}>
              <StillCube of={{ ...PICTURES[step], size: 108 }} />
              <span class="number">{GROUP_NAMES[step]}</span>
              {known && <span class="number second">{usual}</span>}
            </button>
          );
        })}
      </div>
    </Page>
  );
}
