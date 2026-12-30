import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { litFor } from '../../app/walks';
import { type ItemId, LOOK_PAIRS, type Quiz, toTheBeat, weakCases } from '../../training';
import { CubeStage, Segmented } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { LookAhead } from './LookAhead';
import { RunPage } from './Run';

type Way = 'one' | 'ahead' | 'steady';
const WAYS = [{ value: 'one', text: 'One pair' }, { value: 'ahead', text: 'Look ahead' }, { value: 'steady', text: 'Steady' }] as const;

/** Practising the pairs: one at a time, seeing the next one coming, and all four without stopping. */
export function F2lPage() {
  const training = useApp().training.value;
  const [way, setWay] = useState<Way>('one');
  if (!training) return <Page back><CubeStage label="Your cube" /></Page>;
  const choice = <Segmented options={WAYS} value={way} onChange={setWay} label="What to practice" />;
  return way === 'one' ? <RunPage training={training} step="f2l" choice={choice} otherwise={() => <PairTrainer training={training} choice={choice} />} />
    : way === 'steady' ? <Steady training={training} choice={choice} />
      : <Page back action={choice}><Ahead training={training} /></Page>;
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

function Ahead({ training }: { training: Training }) {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  useEffect(() => { void training.quiz(Infinity).then(setQuiz); }, [training]);
  return quiz ? <LookAhead quiz={quiz} /> : <CubeStage label="An example cube" />;
}
