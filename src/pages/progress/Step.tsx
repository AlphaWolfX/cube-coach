import { useMemo } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { type StepAverages, formatSeconds, stepAim, stepChart } from '../../progress';
import { stepTarget } from '../../training';
import { Button, GROUP_NAMES, NumberDisplay, Sheet, SplitChart, type StepGroup } from '../../ui';
import { LookingKey, TurningKey, splitSeconds } from '../../ui/SplitChart';
import { StepHistory } from './StepHistory';

export interface StepSheetProps {
  step: StepGroup;
  averages: StepAverages;
  /** How many of the latest solves to go by. */
  last: number;
  open: boolean;
  onClose: () => void;
}

/** One step of their solves: what goes into it, what to get it to, how it's going, and the way to practise it. */
export function StepSheet({ step, open, onClose, ...rest }: StepSheetProps) {
  return <Sheet open={open} onClose={onClose} label={GROUP_NAMES[step]}><StepDetails step={step} leave={onClose} {...rest} /></Sheet>;
}

const IN_WORDS: Record<StepGroup, string> = { cross: 'the cross', f2l: 'F2L', oll: 'OLL', pll: 'PLL' };

function StepDetails({ step, averages, last, leave }: Pick<StepSheetProps, 'step' | 'averages' | 'last'> & { leave: () => void }) {
  const { progress, training } = useApp();
  const router = useRouter();
  const { turning, turns } = averages[step];
  const time = splitSeconds(averages[step]);
  const reviewed = progress.reviewed.value;
  const goal = progress.goal.time.value;
  const aim = useMemo(() => stepAim(reviewed, step, stepTarget(step, goal)), [reviewed, step, goal]);
  const chart = useMemo(() => stepChart(reviewed, step, { last, goal: aim?.time }), [reviewed, step, last, aim]);
  const pairs = step === 'f2l';
  // Turning the whole cube happens between the pairs, so that's where it's counted: only for solves a gyro saw, and only if there's any.
  const rotations = pairs && averages.rotations && averages.rotations.each >= 0.05 ? averages.rotations.each.toFixed(1) : null;
  // The pairs right below already have both beside their shades.
  const facts = [
    { name: pairs ? 'Looking' : <LookingKey />, value: time.looking }, { name: pairs ? 'Turning' : <TurningKey />, value: time.turning },
    { name: 'Turns', value: turns.toFixed(0) }, { name: 'Turns a second', value: turning ? ((turns * 1_000) / turning).toFixed(1) : '–' },
    ...(rotations ? [{ name: 'Rotations', value: rotations }] : []),
  ];
  return (
    <div class="stack step-sheet">
      <div data-step={step}>
        <NumberDisplay size="result" read={() => time.both} />
        <p class="body centre step-name">{GROUP_NAMES[step]}</p>
      </div>
      <dl class="step-facts" data-step={step}>
        {facts.map(({ name, value }, i) => <div key={i}><dt class="small second">{name}</dt><dd class="body strong">{value}</dd></div>)}
      </dl>
      {pairs && <SplitChart detail rows={averages.pairs.map((pair, i) => ({ name: `Pair ${i + 1}`, kind: step, ...pair }))} />}
      {chart && <StepHistory step={step} data={chart} aim={aim?.time} label={`${GROUP_NAMES[step]} over time`} />}
      {aim && (
        <p class="body centre step-how">
          To average {formatSeconds(goal)}, get {IN_WORDS[step]} to {(aim.time / 1_000).toFixed(1)}{aim.mostly && `, mostly by ${{ looking: 'looking less', turning: 'turning faster' }[aim.mostly]}`}.
        </p>
      )}
      {training.value && <Button onPress={() => { leave(); router.go(step !== 'cross' && step !== 'f2l' && training.value!.focus(step).length ? `train/practise/${step}` : `train/${step}`); }}>Practice</Button>}
    </div>
  );
}
