import './Better.css';
import { useMemo, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import type { Better, Lesson } from '../app/lessons';
import { Page } from '../app/Pages';
import type { PageProps } from '../app/router';
import type { Training } from '../app/training';
import { SOLVING_HOLD } from '../cube/hold';
import { isLastLayer } from '../training';
import { Button, CubeStage, toast } from '../ui';
import { Headline } from './coach/parts';
import { Trainer } from './coach/Trainer';
import { WalkPage } from './coach/WalkPage';
import { useReviewed } from './review/reviewed';

/** One step of a solve done better, on the real cube: the same cross or pair again, or the algorithm it needed. */
export function BetterPage({ params }: PageProps) {
  const [id, step] = params.step.split(':');
  const { lessons } = useReviewed(id);
  const router = useRouter();
  const training = useApp().training.value;
  const [trying, setTrying] = useState(true);
  // Choosing an algorithm changes what there is to say, but not on the page where it's chosen.
  const kept = useRef<Lesson | null>(null);
  const lesson = kept.current ??= lessons?.[Number(step)] ?? null;
  if (!lesson?.better || !training) return <Page back><CubeStage label="A better way" /></Page>;
  const { better, better: { choice, headline: [now, before] } } = lesson;
  if (trying) return <Try better={better} tip={lesson.instead} training={training} onOver={() => (choice ? setTrying(false) : router.back())} />;
  // They know by now how it feels.
  const prefer = (alg: string) => {
    void training.prefer(choice!.item, alg);
    router.back();
  };
  return (
    <WalkPage walks={better.walks} headline={<Headline now={now} before={before} />}
      action={<Button onPress={() => { prefer(choice!.alg); toast('You’ll practice this one now'); }}>Use this one</Button>}>
      <div class="better-choice">
        <Button kind="quiet" onPress={() => setTrying(true)}>Again</Button>
        <Button kind="quiet" onPress={() => prefer(choice!.theirs)}>Keep mine</Button>
      </div>
    </WalkPage>
  );
}

/** A few turns bring the real cube to where it was. Then it's their turn. */
function Try({ better: { practice: { items, state, slot }, choice }, tip, training, onOver }: { better: Better; tip?: string; training: Training; onOver: () => void }) {
  const { ask } = useApp();
  const coached = useMemo(() => {
    const [item] = items;
    const isLast = isLastLayer(item);
    if (isLast && items.length === 1) return training.learn(item, choice?.alg);
    const setups = async (_: unknown, from: string) => {
      if (!slot) return [(await ask('crossAgain', from, state, SOLVING_HOLD)).text];
      const { setup } = await ask('practicePair', from, { slot, like: state }, SOLVING_HOLD);
      return setup ? [setup.turns] : [];
    };
    // Two looks are shown one after the other, and then done alone.
    const tasks = isLast ? (['help', 'test'] as const).flatMap((mode) => items.map((one) => ({ item: one, mode }))) : items.map((one) => ({ item: one, mode: 'test' as const }));
    return training.practise({ next: (done) => tasks[done.length] ?? null, ...(!isLast && { coach: { setups, start: () => state } }) });
  }, [items]);
  const isLast = isLastLayer(items[0]);
  return <Trainer coached={coached} why={isLast ? tip : `First, back to that ${slot ? 'pair' : 'cross'}.`} tip={isLast ? '' : tip} onOver={onOver} />;
}
