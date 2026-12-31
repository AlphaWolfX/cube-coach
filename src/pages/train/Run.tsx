import './Run.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Aim } from '../../app/aim';
import { useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Run, Training } from '../../app/training';
import { type Attempt, isClean, median } from '../../training';
import { Button, CubeStage, Icon, toast } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { tenths } from '../numbers';
import { StillCube } from '../StillCube';
import { pictureOf } from './Cases';
import { Dots } from './Dots';
import { useReady } from './ready';

/**
 * The cases of a step that cost the most against the target: why, an easy way, and then to time. Afterwards, what came
 * of it. `otherwise` is for when nothing's over the target, or not enough is known yet.
 */
export function RunPage({ training, step, choice, otherwise }: {
  training: Training; step: 'f2l' | 'oll' | 'pll'; /** At the bottom, while nothing is running. */ choice?: ComponentChildren; otherwise: () => ComponentChildren;
}) {
  const [round, setRound] = useState(0);
  const [isOver, setOver] = useState(false);
  const isReady = useReady();
  const run = useMemo(() => isReady && training.run(step), [training, step, round, isReady]);
  if (!isReady) return <Page back><CubeStage label="Your cube" /></Page>;
  if (!run) return <>{otherwise()}</>;
  const more = () => { setOver(false); setRound(round + 1); };
  if (isOver) return <Outcome training={training} run={run} onMore={more} />;
  const { practice } = run.coached;
  const aim = run.aims.find(({ item }) => item === practice.task.value?.item);
  return <Trainer key={round} coached={run.coached} aims={run.aims} choice={choice} always={!!choice} corner={aim && <Dots practice={practice} item={aim.item} aim={aim} />} onOver={() => setOver(true)} />;
}

const LATEST = 3;
const timeOf = ({ seeMs, turnMs }: Attempt) => (seeMs ?? 0) + turnMs;

function Outcome({ training, run: { aims, coached }, onMore }: { training: Training; run: Run; onMore: () => void }) {
  const done = aims.flatMap((aim) => {
    const times = coached.practice.attempts.filter((go) => go.item === aim.item && isClean(go)).slice(-LATEST).map(timeOf);
    return times.length ? [{ aim, now: median(times) }] : [];
  });
  const router = useRouter();
  // They skipped all of it.
  useEffect(() => { if (!done.length) router.back(); }, []);
  return (
    <Page back scroll action={<Button onPress={onMore}>Keep going</Button>}>
      <ul class="run">
        {done.map(({ aim, now }) => <Came key={aim.item} training={training} aim={aim} now={now} />)}
      </ul>
    </Page>
  );
}

/** How long it took before, and how long it takes now. */
function Came({ training, aim: { item, name, usualMs, targetMs, choice }, now }: { training: Training; aim: Aim; now: number }) {
  const [isAsked, setAsked] = useState(!!choice);
  const choose = (alg: string, text: string) => { void training.prefer(item, alg); setAsked(false); toast(text); };
  const isThere = now <= targetMs;
  return (
    <li data-step={item.slice(0, 3)}>
      <StillCube of={pictureOf(item)} />
      <div>
        {name && <p class="body strong">{name}</p>}
        <p class="result" aria-label={`${tenths(now)} seconds, was ${tenths(usualMs)}. ${isThere ? 'On target' : `Target ${tenths(targetMs)}`}`}>
          <span class="second">{tenths(usualMs)}</span> <span class="run-to">→</span> {tenths(now)}{isThere && <Icon name="check" size={22} />}
        </p>
        {isAsked && (
          <div class="run-choice">
            <Button kind="quiet" onPress={() => choose(choice!.alg, 'You’ll practice this one now')}>Use this one</Button>
            <Button kind="quiet" onPress={() => choose(choice!.theirs, 'Yours stays')}>Keep mine</Button>
          </div>
        )}
      </div>
    </li>
  );
}
