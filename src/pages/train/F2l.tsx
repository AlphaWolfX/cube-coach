import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { wanted } from '../../app/coaches';
import { useApp } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { pairPieces } from '../../app/walks';
import { SLOTS, type Slot } from '../../f2l';
import { type ItemId, LOOK_PAIRS, type NextTask, type Quiz, kindOf, toTheBeat, weakCases } from '../../training';
import { CubeStage, Segmented } from '../../ui';
import { Coached } from './coached';
import { LookAhead } from './LookAhead';
import { Trainer } from './Trainer';

type Way = 'one' | 'ahead' | 'steady';
const WAYS = [{ value: 'one', text: 'One pair' }, { value: 'ahead', text: 'Look ahead' }, { value: 'steady', text: 'Steady' }] as const;
const ALL_PAIRS = [...new Set(SLOTS.flatMap(pairPieces))];

/** Practising the pairs: one at a time, seeing the next one coming, and all four without stopping. */
export function F2lPage() {
  const training = useApp().training.value;
  const [way, setWay] = useState<Way>('one');
  if (!training) return <Page back><CubeStage label="Your cube" /></Page>;
  const choice = <Segmented options={WAYS} value={way} onChange={setWay} label="What to practise" />;
  return way === 'one' ? <PairTrainer training={training} choice={choice} />
    : way === 'steady' ? <Steady training={training} choice={choice} />
      : <Page back action={choice}><Ahead training={training} /></Page>;
}

/** One pair after another, or the same case for as long as they like. */
export function PairTrainer({ training, item, choice }: { training: Training; item?: ItemId; choice?: ComponentChildren }) {
  const app = useApp();
  const coached = useMemo(() => {
    let slot: Slot = SLOTS[0];
    const weak = weakCases('f2l', { catalogue: training.catalogue, skills: () => training.skills.peek(), goalMs: training.goal });
    const next: NextTask = item ? () => ({ item, mode: 'test' }) : weak;
    return new Coached({
      app, training, next,
      pieces: (one, start) => pairPieces(slot = wanted(one, start)[0] ?? slot),
      plan: (_, state, hold) => app.ask('pairPlan', state, slot, hold),
      story: (made, hold) => app.ask('pairStory', made, hold),
    });
  }, [app, training, item]);
  const isNew = useMemo(() => !training.attempts.some((go) => kindOf(go.item) === 'f2l' && go.source === 'drill'), [coached.practice.goes.value]);
  return <Trainer coached={coached} choice={choice} always brief={isNew ? 'Bring the two together, then slide them in.' : undefined} />;
}

/** All four pairs to a beat that's slow enough to never stop. */
function Steady({ training, choice }: { training: Training; choice: ComponentChildren }) {
  const app = useApp();
  const coached = useMemo(() => new Coached({
    app, training, before: ALL_PAIRS, pieces: () => ALL_PAIRS,
    next: toTheBeat(LOOK_PAIRS, Infinity, training.tempo(), training.attempts),
  }), [app, training]);
  return <Trainer coached={coached} choice={choice} always brief="One turn on every beat. Look for the next pair meanwhile." />;
}

function Ahead({ training }: { training: Training }) {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  useEffect(() => { void training.quiz(Infinity).then(setQuiz); }, [training]);
  return quiz ? <LookAhead quiz={quiz} /> : <CubeStage label="An example cube" />;
}
