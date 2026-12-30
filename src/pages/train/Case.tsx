import './Case.css';
import { useMemo, useState } from 'preact/hooks';
import type { Coached } from '../../app/coached';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import type { Training } from '../../app/training';
import { caseWalk, choicesFor } from '../../app/walks';
import { type ItemId, kindOf } from '../../training';
import { Button, Facts, Icon, IconButton, List, Row, Sheet, turnText } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { WalkPage } from '../coach/WalkPage';
import { tenths } from '../numbers';
import { Dots } from './Dots';
import { PairTrainer } from './F2l';

/** One case: `train/case/` and its item, encoded, such as `oll:27` or `f2l:top-front%2Fright-r`. */
export function CasePage({ params }: PageProps) {
  const training = useApp().training.value;
  const router = useRouter();
  const [coached, setCoached] = useState<Coached | null>(null);
  const item = training?.catalogue.find(({ id }) => id === params.id)?.id;
  if (!training || !item) return <Page back>{null}</Page>;
  if (kindOf(item) === 'f2l') return <PairTrainer training={training} item={item} />;
  return coached ? <Trainer coached={coached} corner={<Dots practice={coached.practice} item={item} />} onOver={() => setCoached(null)} />
    : <CaseLesson training={training} item={item} onPractise={() => setCoached(training.learn(item))} onKnown={() => router.back()} />;
}

/** A last-layer case before it's practised: what to look for, and how it goes. */
export function CaseLesson({ training, item, onPractise, onKnown }: {
  training: Training; item: ItemId; onPractise: () => void; /** They said they know it already. */ onKnown: () => void;
}) {
  const { link } = useApp();
  const preferred = training.preferred.value[item];
  const walks = useMemo(() => [caseWalk(item, preferred)], [item, preferred]);
  const [choosing, setChoosing] = useState(false);
  // Until the first go there's only their word for it.
  const { goes, seeMs, turnMs } = training.skills.value.get(item)!;
  const isKnown = training.knows.value.includes(item);
  const know = () => {
    void training.know(item, !isKnown);
    if (!isKnown) onKnown();
  };
  const practise = () => {
    onPractise();
    if (link.status.peek() === 'off') void link.connect();
  };
  const { all, chosen } = useMemo(() => choicesFor(item, preferred, training.goesAt(item)), [item, preferred, goes]);
  return (
    <WalkPage walks={walks} waits action={<Button onPress={practise}>Practise</Button>} corner={(
      <div class="case-corner">
        {!goes && <Button kind="quiet" onPress={know}>{isKnown ? 'I don’t know it' : 'I know it'}</Button>}
        {all.length > 1 && <IconButton icon="more" label="Other algorithms" onPress={() => setChoosing(true)} />}
      </div>
    )}>
      {seeMs !== null && turnMs !== null && <Facts facts={[{ name: 'Seeing', value: tenths(seeMs) }, { name: 'Turning', value: tenths(turnMs) }]} />}
      {/* The one with the tick is what's taught, here and in every session. */}
      <Sheet open={choosing} onClose={() => setChoosing(false)} label="Algorithms">
        <List>
          {all.map(({ key, chunks }) => (
            <Row key={key} after={key === chosen && <Icon name="check" />} onPress={() => { void training.prefer(item, key); setChoosing(false); }}>
              <span class="case-choice">{chunks.map(({ text }, i) => <span key={i}>{turnText(text)}</span>)}</span>
            </Row>
          ))}
        </List>
      </Sheet>
    </WalkPage>
  );
}
