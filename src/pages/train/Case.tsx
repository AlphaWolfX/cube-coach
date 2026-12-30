import { useEffect, useState } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Practice } from '../../app/practice';
import type { PageProps } from '../../app/router';
import type { Training } from '../../app/training';
import { type ItemId, kindOf } from '../../training';
import { DrillPage } from './Drill';
import { PairTrainer } from './F2l';
import { LessonPage } from './Lesson';

/** One case: `train/case/` and its item, encoded, such as `oll:27` or `f2l:top-front%2Fright-r`. */
export function CasePage({ params }: PageProps) {
  const training = useApp().training.value;
  const item = training?.catalogue.find(({ id }) => id === params.id)?.id;
  if (training && item && kindOf(item) === 'f2l') return <PairTrainer training={training} item={item} />;
  return training && item ? <Case training={training} item={item} /> : <Page back>{null}</Page>;
}

function Case({ training, item }: { training: Training; item: ItemId }) {
  const router = useRouter();
  const [practice, setPractice] = useState<Practice | null>(null);
  const over = practice?.phase.value === 'finished';
  useEffect(() => { if (over) setPractice(null); }, [over]);
  return practice && !over ? <DrillPage practice={practice} learning={item} />
    : <LessonPage training={training} item={item} onPractise={() => setPractice(training.learn(item))} onKnown={() => router.back()} />;
}
