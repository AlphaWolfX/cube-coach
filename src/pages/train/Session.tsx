import { useMemo } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { useCube, useHeld, useImmersive, useNextTurn } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { Practice } from '../../app/practice';
import type { Session } from '../../app/training';
import { Button, CubeStage, TurnStrip } from '../../ui';

/** Today's session, part by part. */
export function SessionPage() {
  const training = useApp().training.value;
  const session = useMemo(() => training?.session(), [training]);
  return session ? <Parts session={session} /> : <Page back>{null}</Page>;
}

function Parts({ session }: { session: Session }) {
  const router = useRouter();
  const part = session.part.value;
  const practice = session.practice.value;
  const isOver = practice?.phase.value === 'finished';
  const action = part?.part === 'solves' ? <Button onPress={() => router.tab('solve')}>Solve</Button>
    : practice && !isOver ? null : <Button onPress={() => (part ? void session.next() : router.back())}>{part ? 'Next' : 'Done'}</Button>;
  return (
    <Page back action={action}>
      <CubeStage label="Your cube" />
      {practice && <OnTheCube key={part!.part} practice={practice} />}
    </Page>
  );
}

/** One go after another. */
function OnTheCube({ practice }: { practice: Practice }) {
  const { link } = useApp();
  const held = useHeld();
  useCube(practice);
  useNextTurn(() => ({ turn: practice.next.value }));
  useImmersive(practice.phase.value === 'turning');
  const turns = practice.phase.value === 'setup' ? practice.setup.value : practice.hint.value;
  if (link.status.value !== 'on') return <Button onPress={() => void link.connect()}>Connect cube</Button>;
  return (
    <>
      {practice.phase.value === 'setup' && !link.hold.value && <p class="body centre">Yellow up, green facing you</p>}
      <TurnStrip turns={turns.map((turn) => ({ ...turn, text: held(turn.text) }))} />
      <p class="body centre" role="status">{practice.problem.value || practice.remark.value}</p>
    </>
  );
}
