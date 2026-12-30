import { useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import type { Better } from '../app/lessons';
import { Page } from '../app/Pages';
import type { PageProps } from '../app/router';
import type { Training } from '../app/training';
import { SOLVING_HOLD } from '../cube/hold';
import { isLastLayer } from '../training';
import { Button, CubeStage } from '../ui';
import { Headline } from './coach/parts';
import { Trainer } from './coach/Trainer';
import { WalkPage } from './coach/WalkPage';
import { useReviewed } from './review/reviewed';

/** One step of a solve done better, from the cube as it was. Then on the real cube. */
export function BetterPage({ params }: PageProps) {
  const [id, step] = params.step.split(':');
  const { lessons } = useReviewed(id);
  const training = useApp().training.value;
  const [trying, setTrying] = useState(false);
  const better = lessons?.[Number(step)]?.better;
  if (!better || !training) return <Page back><CubeStage label="A better way" /></Page>;
  if (trying) return <Try better={better} training={training} />;
  const [now, before] = better.headline;
  return <WalkPage walks={better.walks} headline={() => <Headline now={now} before={before} />} action={<Button onPress={() => setTrying(true)}>Try it</Button>} />;
}

/** A few turns bring the real cube to where it was. Then it's their turn. */
function Try({ better: { practice: { items, state, slot } }, training }: { better: Better; training: Training }) {
  const { ask } = useApp();
  const router = useRouter();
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
    });
  }, [items]);
  return <Trainer coached={coached} onOver={() => router.back()} />;
}
