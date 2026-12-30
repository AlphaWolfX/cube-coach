import './Better.css';
import { useMemo, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import type { Better } from '../app/lessons';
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

/** One step of a solve done better, from the cube as it was. Then on the real cube. */
export function BetterPage({ params }: PageProps) {
  const [id, step] = params.step.split(':');
  const { lessons } = useReviewed(id);
  const router = useRouter();
  const training = useApp().training.value;
  const [trying, setTrying] = useState(false);
  // Choosing an algorithm changes what there is to say, but not on the page where it's chosen.
  const kept = useRef<Better | null>(null);
  const better = kept.current ??= lessons?.[Number(step)]?.better ?? null;
  if (!better || !training) return <Page back><CubeStage label="A better way" /></Page>;
  const { choice, headline: [now, before] } = better;
  if (trying) return <Try better={better} training={training} onOver={() => (choice ? setTrying(false) : router.back())} />;
  const tryIt = () => setTrying(true);
  const prefer = (alg: string) => {
    void training.prefer(choice!.item, alg);
    router.back();
  };
  return (
    <WalkPage walks={better.walks} own={better.own} headline={<Headline now={now} before={before} />}
      action={choice ? <Button onPress={() => { prefer(choice.alg); toast('You’ll practice this one now'); }}>Use this one</Button> : <Button onPress={tryIt}>Try it</Button>}>
      {choice && (
        <div class="better-choice">
          <Button kind="quiet" onPress={tryIt}>Try it</Button>
          <Button kind="quiet" onPress={() => prefer(choice.theirs)}>Keep mine</Button>
        </div>
      )}
    </WalkPage>
  );
}

/** A few turns bring the real cube to where it was. Then it's their turn. */
function Try({ better: { practice: { items, state, slot }, choice }, training, onOver }: { better: Better; training: Training; onOver: () => void }) {
  const { ask } = useApp();
  const coached = useMemo(() => {
    const isLast = isLastLayer(items[0]);
    const setups = async (_: unknown, from: string) => {
      if (!slot) return [(await ask('crossAgain', from, state, SOLVING_HOLD)).text];
      const { setup } = await ask('practicePair', from, { slot, like: state }, SOLVING_HOLD);
      return setup ? [setup.turns] : [];
    };
    return training.practise({
      next: (done) => (done.length < items.length ? { item: items[done.length], mode: isLast ? 'help' : 'test' } : null),
      ...(!isLast && { coach: { setups, start: () => state } }),
      ...(choice && { preferred: { [choice.item]: choice.alg } }),
    });
  }, [items]);
  return <Trainer coached={coached} onOver={onOver} />;
}
