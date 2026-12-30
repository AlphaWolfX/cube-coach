import './GoalSheet.css';
import { useEffect } from 'preact/hooks';
import { useApp } from '../app/context';
import { formatSeconds, level, towardsTarget } from '../progress';
import { paceText } from '../training';
import { IconButton, NumberDisplay, Sheet } from '../ui';

const STEP_MS = 5_000;
const LEAST_MS = 10_000;

/** The average to work towards, how often they already get there and how long it may take. */
export function GoalSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} label="Goal"><GoalChoice /></Sheet>;
}

function GoalChoice() {
  const { progress } = useApp();
  const { averages, goal, overview } = progress;
  const time = goal.time.value;
  useEffect(() => { progress.lookBack().catch(console.error); }, [progress, time]);
  const average = level(averages);
  const pace = overview.value?.pace;
  const about = [towardsTarget(averages, time)?.text, average !== null && pace && paceText(pace, average)].filter(Boolean).join(' ');
  return (
    <div class="goal">
      <IconButton filled icon="minus" label="A faster goal" disabled={time <= LEAST_MS} onPress={() => goal.choose(time - STEP_MS)} />
      <NumberDisplay size="result" read={() => `Under ${formatSeconds(time)}`} />
      <IconButton filled icon="plus" label="An easier goal" disabled={time >= goal.nearest} onPress={() => goal.choose(time + STEP_MS)} />
      <p class="body second centre" role="status">{about}</p>
    </div>
  );
}
