import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { Practice } from '../../app/practice';
import type { Session, Training } from '../../app/training';
import type { SessionPart } from '../../training';
import { Button, CubeStage } from '../../ui';
import { DrillPage } from './Drill';
import { LessonPage } from './Lesson';
import { QuizPage } from './Quiz';

/** Today's session, one part after another. */
export function SessionPage() {
  const training = useApp().training.value;
  const session = useMemo(() => training?.session(), [training]);
  const router = useRouter();
  const part = session?.part.value;
  useEffect(() => { if (session?.isOver) router.back(); }, [part]);
  if (!session || !part) return <Page back><CubeStage label="Your cube" /></Page>;
  const [practice, quiz] = [session.practice.value, session.quiz.value];
  return quiz ? <QuizPage quiz={quiz} onOver={() => void session.next()} />
    : practice ? <Part key={part.part} training={training!} session={session} part={part} practice={practice} />
      : <Solves session={session} part={part} />;
}

/** One part on the cube. A case nobody has practised yet is looked at first. */
function Part({ training, session, part, practice }: { training: Training; session: Session; part: SessionPart; practice: Practice }) {
  const { part: kind, items: [item], how, why } = part;
  const [seen, setSeen] = useState(kind !== 'new' || !!training.skills.peek().get(item)!.goes);
  const next = () => void session.next();
  const over = practice.phase.value === 'finished';
  useEffect(() => { if (over) next(); }, [over]);
  return seen ? <DrillPage practice={practice} line={how || why} learning={kind === 'new' ? item : undefined} />
    : <LessonPage training={training} item={item} onPractise={() => setSeen(true)} onKnown={next} />;
}

/** Real solves come last, where it all has to come together. */
function Solves({ session, part: { goes, why } }: { session: Session; part: SessionPart }) {
  const router = useRouter();
  const solve = () => {
    router.tab('solve');
    void session.next();
  };
  return (
    <Page back action={<Button onPress={solve}>{goes === 1 ? 'One solve' : `${goes} solves`}</Button>}>
      <CubeStage label="Your cube" />
      <div class="drill"><p class="body centre">{why}</p></div>
    </Page>
  );
}
