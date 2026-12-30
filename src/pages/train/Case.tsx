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
  const [preferred, taught] = [training.preferred.value[item], training.taught.value[item]];
  const walks = useMemo(() => [caseWalk(item, taught)], [item, taught]);
  const [choosing, setChoosing] = useState(false);
  // Until the first go there's only their word for it.
  const skill = training.skills.value.get(item)!;
  const { goes } = skill;
  const record = training.records.value.get(item);
  const isKnown = training.says.value.includes(item);
  const know = () => {
    void training.know(item, !isKnown);
    if (!isKnown) onKnown();
  };
  const practise = () => {
    onPractise();
    if (link.status.peek() === 'off') void link.connect();
  };
  const { all, chosen, theirs, better } = useMemo(() => choicesFor(item, preferred, training.goesAt(item), taught), [item, preferred, taught, skill]);
  const choose = (key: string) => { void training.prefer(item, key); setChoosing(false); };
  // Solves say more than practice, where they know what's coming.
  const { seeMs, turnMs } = record?.times ? record : skill;
  const facts = [
    ...(record?.times ? [{ name: 'Done', value: `${record.times}×` }, { name: 'Average', value: tenths(record.averageMs!) }] : []),
    ...(seeMs !== null && turnMs !== null ? [{ name: 'Seeing', value: tenths(seeMs) }, { name: 'Turning', value: tenths(turnMs) }] : []),
    ...(record?.wrong ? [{ name: 'Wrong', value: `${record.wrong}×` }] : []),
  ];
  return (
    <WalkPage walks={walks} waits action={<Button onPress={practise}>Practice</Button>} corner={(
      <div class="case-corner">
        {!goes && !skill.times && <Button kind="quiet" onPress={know}>{isKnown ? 'I don’t know it' : 'I know it'}</Button>}
        {all.length > 1 && <IconButton icon="more" label="Other algorithms" onPress={() => setChoosing(true)} />}
      </div>
    )}>
      <Facts facts={facts} />
      {better && <Button kind="quiet" onPress={() => setChoosing(true)}>{`Try another: ${firstOf(all[0].about)}`}</Button>}
      {/* The one with the tick is what's taught, here and in every session. */}
      <Sheet open={choosing} onClose={() => setChoosing(false)} label="Algorithms">
        <List>
          {all.map(({ key, chunks, about }) => (
            <Row key={key} detail={key === better ? <span class="case-better" data-step={kindOf(item)}>{about}</span> : about} onPress={() => choose(key)}
              after={<span class="case-mark">{key === theirs && <span class="small second">Yours</span>}{key === chosen && <Icon name="check" />}</span>}>
              <span class="case-choice">{chunks.map(({ text }, i) => <span key={i}>{turnText(text)}</span>)}</span>
            </Row>
          ))}
        </List>
        {better && theirs && <div class="case-keep"><Button kind="quiet" onPress={() => choose(theirs)}>Keep mine</Button></div>}
      </Sheet>
    </WalkPage>
  );
}

/** The best reason, in the middle of a sentence. */
const firstOf = (reasons: string) => (reasons[0].toLowerCase() + reasons.slice(1)).split(',')[0];
