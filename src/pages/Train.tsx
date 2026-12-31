import './Train.css';
import { useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import { CROSS_PIECES, LAST_LAYER, pairPieces } from '../app/walks';
import { SOLVING_HOLD } from '../cube/hold';
import { SOLVED } from '../cube/state';
import { caseOf, readyState } from '../lastlayer';
import { formatSeconds, stepAverages, timeOf } from '../progress';
import { kindOf, stepTarget } from '../training';
import { Button, GROUP_NAMES, Icon, type StepGroup } from '../ui';
import type { Still } from '../view3d';
import { CubeSign } from './CubeSign';
import { GoalSheet } from './GoalSheet';
import { StillCube } from './StillCube';

/** The cube with only the pieces of a step in colour. */
const PICTURES: Record<StepGroup, Still> = {
  cross: { state: SOLVED, highlight: { pieces: CROSS_PIECES } },
  f2l: { state: SOLVED, hold: SOLVING_HOLD, highlight: { pieces: pairPieces('FL') } },
  oll: { state: readyState(caseOf('OLL 27')), hold: SOLVING_HOLD, highlight: { colour: 'D' } },
  pll: { state: readyState(caseOf('T')), hold: SOLVING_HOLD, highlight: { pieces: LAST_LAYER } },
};
const STEPS = Object.keys(GROUP_NAMES) as StepGroup[];

const seconds = (ms: number) => (ms / 1_000).toFixed(1);

/** The time they're working towards, what each step takes and what it may take for that, and the way to practise. */
export function TrainPage() {
  const { training: { value: training }, progress, trouble, retry } = useApp();
  const router = useRouter();
  const [choosing, setChoosing] = useState(false);
  const goal = progress.goal.time.value;
  const reviewed = progress.reviewed.value;
  const averages = useMemo(() => stepAverages(reviewed), [reviewed]);
  const steps = STEPS.map((step) => {
    const [now, target] = [averages && timeOf(averages[step]), stepTarget(step, goal)];
    // As it's shown: nobody has a tenth of a second to win that they can't see.
    const over = now === null ? 0 : Number(seconds(now)) - Number(seconds(target));
    return { step, now, target, over };
  });
  const worst = steps.reduce((most, one) => (one.over > most.over ? one : most));
  const isWorst = (one: typeof worst) => one === worst && one.over > 0;

  const session = training?.isUnderWay ? training.session() : null;
  const first = session ? session.part.value : training?.plan.value[0];
  // What it starts with, if that isn't where the most is to win.
  const kind = first?.items.length ? kindOf(first.items[0]) : null;
  const other = kind && kind !== 'look' && kind !== worst.step ? `${GROUP_NAMES[kind]} first.` : '';
  // What the session is for, where the rows don't say it already: the half of a step it works on, and the new thing after it. Under way, the part at hand.
  const pointed = isWorst(worst) && worst.step !== 'f2l' ? worst.step : undefined;
  const line = !training ? '' : session ? (first && training.lineFor([first])) || first?.why : training.lineFor(undefined, pointed);
  // Better nothing than a reason that's about to change.
  // Without practice the button can't be pressed, and this says why. It opens by itself.
  const why = !training ? trouble.value || 'Getting practice ready…' : !session && !training.isPlanned ? '' : line || other;
  return (
    <Page tabs corner={<CubeSign />} action={(
      <>
        <p class="body centre second train-why">{why}</p>
        {!training && trouble.value ? <Button onPress={retry}>Try again</Button>
          : <Button disabled={!training} onPress={() => router.go('train/session')}>{session ? 'Continue' : 'Practice'}</Button>}
      </>
    )}>
      <button type="button" class="result train-goal" aria-label={`Goal: under ${formatSeconds(goal)} seconds. Change it`} onClick={() => setChoosing(true)}>
        Under {formatSeconds(goal)}<Icon name="forward" size={18} />
      </button>
      <div class="train">
        {steps.map((one) => {
          const { step, now, target, over } = one;
          return (
            <button key={step} type="button" data-step={step} data-worst={isWorst(one) || undefined} onClick={() => router.go(`train/${step}`)}
              aria-label={`${GROUP_NAMES[step]}, ${now === null ? '' : `${seconds(now)} seconds on average, `}${over > 0 || now === null ? `${seconds(target)} for your goal` : 'fast enough for your goal'}`}>
              <StillCube of={{ ...PICTURES[step], size: 108 }} />
              <span class="number">{GROUP_NAMES[step]}</span>
              <span class="number train-times">
                {now !== null && <span>{seconds(now)}</span>}
                {now !== null && over > 0 && <span class="train-to">→</span>}
                {now !== null && over <= 0 ? <Icon name="check" size={20} /> : <span class="train-target">{seconds(target)}</span>}
              </span>
            </button>
          );
        })}
      </div>
      <GoalSheet open={choosing} onClose={() => setChoosing(false)} />
    </Page>
  );
}
