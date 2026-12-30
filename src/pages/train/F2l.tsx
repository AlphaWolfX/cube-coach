import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { litFor } from '../../app/walks';
import { type ItemId, LOOK_PAIRS, toTheBeat, weakCases } from '../../training';
import { CubeStage, Segmented } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { LookAhead } from './LookAhead';
import { RunPage } from './Run';
import { useReady } from './ready';

type Way = 'ahead' | 'steady' | 'one';
const WAYS = [{ value: 'ahead', text: 'Look ahead' }, { value: 'steady', text: 'No stops' }, { value: 'one', text: 'One pair' }] as const;

/** Practising the pairs: seeing the next one coming, all four without stopping, and one at a time. */
export function F2lPage() {
  const training = useApp().training.value;
  const isReady = useReady();
  return training && isReady ? <F2l training={training} /> : <Page back><CubeStage label="Your cube" /></Page>;
}

/** It opens on what helps most: whoever loses time between the pairs has to see them sooner. */
function F2l({ training }: { training: Training }) {
  const [way, setWay] = useState<Way>(() => (training.isFindingSlow ? 'ahead' : 'one'));
  const choice = <Segmented options={WAYS} value={way} onChange={setWay} label="What to practice" />;
  return way === 'ahead' ? <LookAhead training={training} choice={choice} />
    : way === 'steady' ? <Steady training={training} choice={choice} />
      : <RunPage training={training} step="f2l" choice={choice} otherwise={() => <PairTrainer training={training} choice={choice} />} />;
}

/** One pair after another, or the same case for as long as they like. */
export function PairTrainer({ training, item, choice }: { training: Training; item?: ItemId; choice?: ComponentChildren }) {
  const coached = useMemo(() => training.practise({
    next: item ? () => ({ item, mode: 'test' })
      : weakCases('f2l', { catalogue: training.catalogue, skills: () => training.skills.peek(), goalMs: training.goal }),
  }), [training, item]);
  return <Trainer coached={coached} choice={choice} always />;
}

/** All four pairs to a beat that's slow enough to never stop. */
function Steady({ training, choice }: { training: Training; choice: ComponentChildren }) {
  const coached = useMemo(() => training.practise({
    next: toTheBeat(LOOK_PAIRS, Infinity, training.tempo(), training.attempts), lit: litFor(LOOK_PAIRS, ''),
  }), [training]);
  return <Trainer coached={coached} choice={choice} always />;
}
