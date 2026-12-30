import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { type StepAverages, type TimeChart, formatSeconds, hasDate, stepTargets } from '../../progress';
import { Button, Facts, GROUP_NAMES, NumberDisplay, Sheet, SplitChart, type StepGroup, TrendChart } from '../../ui';
import { when } from '../numbers';

export interface StepSheetProps { step: StepGroup; averages: StepAverages; open: boolean; onClose: () => void }

/** One step of all their solves: what goes into it, how it's going, and the way to practise it. */
export function StepSheet({ step, averages, open, onClose }: StepSheetProps) {
  return <Sheet open={open} onClose={onClose} label={GROUP_NAMES[step]}><StepDetails step={step} averages={averages} leave={onClose} /></Sheet>;
}

/** Solves in the chart. */
const LATEST = 500;
const seconds = (ms: number) => (ms / 1_000).toFixed(1);

function StepDetails({ step, averages, leave }: Pick<StepSheetProps, 'step' | 'averages'> & { leave: () => void }) {
  const { ask, library, progress, training } = useApp();
  const router = useRouter();
  const { thinking, turning, turns } = averages[step];
  const reviewed = progress.reviewed.value;
  const next = progress.goal.next.value;
  const target = useMemo(() => stepTargets(reviewed, next)?.find(({ name }) => name === step)?.target, [reviewed, next]);
  const [chart, setChart] = useState<TimeChart | null>(null);
  useEffect(() => {
    let left = false;
    ask('stepChart', reviewed, step, { last: LATEST, goal: target }).then((found) => { if (!left) setChart(found); }, console.error);
    return () => { left = true; };
  }, [reviewed, step, target]);
  return (
    <div class="stack">
      <div data-step={step}>
        <NumberDisplay size="result" read={() => seconds(thinking + turning)} />
        <p class="body centre step-name">{GROUP_NAMES[step]}</p>
      </div>
      <Facts facts={[{ name: 'Thinking', value: seconds(thinking) }, { name: 'Turning', value: seconds(turning) }, { name: 'Turns', value: turns.toFixed(0) }]} />
      {step === 'f2l' && <SplitChart rows={averages.pairs.map((pair, i) => ({ name: `Pair ${i + 1}`, kind: step, ...pair }))} />}
      <div style={{ minHeight: '160px' }}>
        {chart && (
          <TrendChart height={160} data={chart} label={`${GROUP_NAMES[step]} over time`}
            goal={target === undefined ? undefined : { at: target, text: `${seconds(target)} for a ${formatSeconds(next)}` }}
            describe={({ id, y }) => {
              const solve = library.find(id);
              return `${seconds(y)}${solve && hasDate(solve) ? `  ${when(solve.at)}` : ''}`;
            }} />
        )}
      </div>
      {training.value && <Button onPress={() => { leave(); router.go(`train/${step}`); }}>Practise</Button>}
    </div>
  );
}
