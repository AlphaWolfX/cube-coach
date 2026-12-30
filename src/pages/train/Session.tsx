import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Coached } from '../../app/coached';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Session, Training } from '../../app/training';
import { LOOK_AHEAD, type SessionPart, isLastLayer } from '../../training';
import { Button, CubeStage } from '../../ui';
import { Line } from '../coach/parts';
import { Trainer } from '../coach/Trainer';
import { CaseLesson } from './Case';
import { Dots } from './Dots';
import { LookAhead } from './LookAhead';
import { useReady } from './ready';

/** Today's session, one part after another. */
export function SessionPage() {
  const training = useApp().training.value;
  const isReady = useReady();
  const session = useMemo(() => (isReady ? training?.session() : undefined), [training, isReady]);
  const router = useRouter();
  const part = session?.part.value;
  useEffect(() => { if (session?.isOver) router.back(); }, [part]);
  if (!session || !part) return <Page back><CubeStage label="Your cube" /></Page>;
  const coached = session.coached.value;
  if (!coached) return <Solves session={session} part={part} />;
  const [item] = part.items;
  return item === LOOK_AHEAD ? <LookAhead key={item} training={training!} coached={coached} why={part.why} onOver={() => session.next()} />
    : <Part key={`${part.part} ${item}`} training={training!} session={session} part={part} coached={coached} />;
}

/** One part on the cube. An algorithm nobody has practised yet is looked at first. */
function Part({ training, session, part, coached }: { training: Training; session: Session; part: SessionPart; coached: Coached }) {
  const { part: kind, items: [item], why } = part;
  const [seen, setSeen] = useState(kind !== 'new' || !isLastLayer(item) || !!training.skills.peek().get(item)!.goes);
  const next = () => session.next();
  const { aims } = session;
  const at = coached.practice.task.value?.item;
  const aim = aims?.find((one) => one.item === at);
  return seen ? <Trainer coached={coached} why={aims ? '' : why} aims={aims} corner={(kind === 'new' || aim) && <Dots practice={coached.practice} item={aim?.item ?? item} aim={aim} />} onOver={next} />
    : <CaseLesson training={training} item={item} onPractise={() => setSeen(true)} onKnown={next} />;
}

/** Real solves come last, where it all has to come together. */
function Solves({ session, part: { goes, why } }: { session: Session; part: SessionPart }) {
  const router = useRouter();
  const solve = () => {
    router.tab('solve');
    session.next();
  };
  return (
    <Page back action={<Button onPress={solve}>{goes === 1 ? 'One solve' : `${goes} solves`}</Button>}>
      <CubeStage label="Your cube" />
      <div class="coach"><Line>{why}</Line></div>
    </Page>
  );
}
