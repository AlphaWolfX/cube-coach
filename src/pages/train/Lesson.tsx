import './Lesson.css';
import { useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import { usePicture } from '../../app/hooks';
import { Page } from '../../app/Pages';
import type { Training } from '../../app/training';
import { type ItemId, type Skill, isLastLayer } from '../../training';
import { Button, CubeStage, Facts, Icon, IconButton, List, Row, Sheet, turnText } from '../../ui';
import { tenths } from '../numbers';
import { Chunks } from './Chunks';
import { type Lesson, LessonPlayer, choicesFor, useLesson } from './lessons';

export interface LessonPageProps {
  training: Training;
  item: ItemId;
  onPractise: () => void;
  /** They said they know it already. */
  onKnown: () => void;
}

/** One case before it's practised: what to look for, and how it goes. */
export function LessonPage({ training, item, onPractise, onKnown }: LessonPageProps) {
  const { link } = useApp();
  const lesson = useLesson(item);
  const [choosing, setChoosing] = useState(false);
  const practise = () => {
    onPractise();
    if (link.status.peek() === 'off') void link.connect();
  };
  // Until the first go there's only their word for it.
  const skill = training.skills.value.get(item)!;
  const untried = !skill.goes;
  const isKnown = training.knows.value.includes(item);
  const know = () => {
    training.knows.value = isKnown ? training.knows.value.filter((id) => id !== item) : [...training.knows.value, item];
    if (!isKnown) onKnown();
  };
  const hasChoice = isLastLayer(item) && choicesFor(training, item).all.length > 1;
  const corner = (
    <div class="lesson-corner">
      {untried && <Button kind="quiet" onPress={know}>{isKnown ? 'I don’t know it' : 'I know it'}</Button>}
      {hasChoice && <IconButton icon="more" label="Other algorithms" onPress={() => setChoosing(true)} />}
    </div>
  );
  return (
    <Page back corner={corner} action={lesson && <Button onPress={practise}>Practise</Button>}>
      <CubeStage label={lesson?.look} />
      {lesson && <Look lesson={lesson} skill={skill} />}
      {hasChoice && <Algorithms training={training} item={item} open={choosing} onClose={() => setChoosing(false)} />}
    </Page>
  );
}

function Look({ lesson, skill: { seeMs, turnMs } }: { lesson: Lesson; skill: Skill }) {
  const [player, setPlayer] = useState<LessonPlayer | null>(null);
  usePicture((picture) => {
    const made = new LessonPlayer(picture, lesson);
    setPlayer(made);
    return () => { made.stop(); setPlayer(null); };
  }, [lesson]);
  const at = player?.at.value ?? null;
  const playing = !!player?.playing.value;
  const { beats, why, name, look } = lesson;
  const reason = at === null ? undefined : why[Math.min(beats[Math.min(at, beats.length - 1)].chunk, why.length - 1)];
  return (
    <div class="lesson">
      <p class="body centre" role="status">
        <span>{reason ?? <>{name && <span class="strong">{name}. </span>}{look}</>}</span>
      </p>
      <Chunks beats={beats} at={at} onChunk={(i) => player?.chunk(i)}
        before={<IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} onPress={() => player?.toggle()} />} />
      {seeMs !== null && turnMs !== null && <Facts facts={[{ name: 'Seeing', value: tenths(seeMs) }, { name: 'Turning', value: tenths(turnMs) }]} />}
    </div>
  );
}

/** The one with the tick is what's taught, here and in every session. */
function Algorithms({ training, item, open, onClose }: { training: Training; item: ItemId; open: boolean; onClose: () => void }) {
  const { all, chosen } = choicesFor(training, item);
  return (
    <Sheet open={open} onClose={onClose} label="Algorithms">
      <List>
        {all.map(({ key, chunks }) => (
          <Row key={key} after={key === chosen && <Icon name="check" />} onPress={() => { void training.prefer(item, key); onClose(); }}>
            <span class="lesson-choice">{chunks.map(({ text }, i) => <span key={i}>{turnText(text)}</span>)}</span>
          </Row>
        ))}
      </List>
    </Sheet>
  );
}
