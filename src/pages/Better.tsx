import './Better.css';
import { useMemo, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import type { Better, Lesson } from '../app/lessons';
import { Page } from '../app/Pages';
import type { PageProps } from '../app/router';
import type { Training } from '../app/training';
import { SOLVING_HOLD } from '../cube/hold';
import { type NextTask, isLastLayer, kindOf } from '../training';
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
  if (trying) return <Try lesson={lesson} better={better} training={training} onOver={() => (choice ? setTrying(false) : router.back())} />;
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

interface TryProps { lesson: Lesson; better: Better; training: Training; onOver: () => void }

/** A few turns bring the real cube to where it was, or to that case again. Then they try it alone, or are led through the better way. */
function Try({ lesson: { text, instead }, better: { practice: { items, state, slot }, choice }, training, onOver }: TryProps) {
  const { ask } = useApp();
  const isLast = isLastLayer(items[0]);
  const coached = useMemo(() => {
    const setups = async (_: unknown, from: string) => {
      if (!slot) return [(await ask('crossAgain', from, state, SOLVING_HOLD)).text];
      const { setup } = await ask('practicePair', from, { slot, like: state }, SOLVING_HOLD);
      return setup ? [setup.turns] : [];
    };
    // One after the other, however often they do each again.
    const next: NextTask = (done, skipped) => {
      const last = (skipped ?? done.at(-1))?.item;
      const item = items[last ? items.indexOf(last) + 1 : 0];
      return item ? { item, mode: 'test' } : null;
    };
    return training.practise({ next, waits: true, ...(choice && { preferred: { [choice.item]: choice.alg } }), ...(!isLast && { coach: { setups, start: () => state } }) });
  }, [items]);
  const where = `First, back to that ${isLast ? kindOf(items[0]).toUpperCase() : slot ? 'pair' : 'cross'}.`;
  return <Trainer coached={coached} why={where} tip={(isLast && instead) || text} offer onOver={onOver} />;
}
