import './Better.css';
import type { ComponentType } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import * as ahead from '../app/ahead';
import { useApp, useRouter } from '../app/context';
import type { Better, Lesson } from '../app/lessons';
import { Page } from '../app/Pages';
import type { PageProps } from '../app/router';
import { readRedone } from '../app/steps';
import type { Training } from '../app/training';
import { SOLVING_HOLD } from '../cube/hold';
import { type NextTask, isLastLayer, kindOf } from '../training';
import { Button, CubeStage, toast } from '../ui';
import { Headline } from './coach/parts';
import { Trainer } from './coach/Trainer';
import { WalkPage } from './coach/WalkPage';
import { useReviewed } from './review/reviewed';
import { LookAhead } from './train/LookAhead';

interface AheadProps { training: Training; start: ahead.AheadStart; was: number; onOver: () => void }
/** The exercise that begins on a real solve. As long as there's only the one with questions, the pair is done alone. */
const LookSooner = Object.keys(ahead).length ? LookAhead as unknown as ComponentType<AheadProps> : null;

/** One step of a solve done better, on the real cube: the same cross or pair again, or the algorithm it needed. */
export function BetterPage({ params }: PageProps) {
  const [id, step] = params.step.split(':');
  const { lessons } = useReviewed(id);
  const router = useRouter();
  const app = useApp();
  const training = app.training.value;
  const redone = app.settings.of('redone', [], readRedone);
  const [trying, setTrying] = useState(true);
  // Choosing an algorithm changes what there is to say, but not on the page where it's chosen.
  const kept = useRef<Lesson | null>(null);
  const lesson = kept.current ??= lessons?.[Number(step)] ?? null;
  if (!lesson?.better || !training) return <Page back><CubeStage label="A better way" /></Page>;
  const { better, better: { choice, ahead: sooner, headline: [now, before] } } = lesson;
  const onOver = () => {
    redone.value = readRedone([...redone.peek().filter((one) => one !== params.step), params.step]);
    if (choice) setTrying(false);
    else router.back();
  };
  if (trying && sooner && LookSooner) return <LookSooner training={training} start={sooner} was={sooner.was} onOver={onOver} />;
  if (trying) return <Try lesson={lesson} better={better} training={training} onOver={onOver} />;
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
function Try({ lesson: { line }, better: { practice: { items, state, slot, blind }, choice }, training, onOver }: TryProps) {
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
      return item ? { item, mode: blind ? 'blind' : 'test' } : null;
    };
    return training.practise({ next, offers: true, ...(choice && { preferred: { [choice.item]: choice.alg } }), ...(!isLast && { coach: { setups, start: () => state } }) });
  }, [items]);
  const where = `First, back to that ${isLast ? kindOf(items[0]).toUpperCase() : slot ? 'pair' : 'cross'}.`;
  return <Trainer coached={coached} why={where} tip={line} onOver={onOver} />;
}
