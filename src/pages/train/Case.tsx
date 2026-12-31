import './Case.css';
import { useMemo, useState } from 'preact/hooks';
import type { Coached } from '../../app/coached';
import { useApp, useRouter } from '../../app/context';
import { Page } from '../../app/Pages';
import type { PageProps } from '../../app/router';
import { bracketIn, firstLookOf, habitOf, itemOf, partFirst, withCorners } from '../../app/coaches';
import type { Player } from '../../app/player';
import type { Training } from '../../app/training';
import { type CaseNotes, caseNotes, caseWalk, choicesFor } from '../../app/walks';
import { namedBy } from '../../cube/triggers';
import { type CaseId, caseOf } from '../../lastlayer';
import { BACK_SLOTS, type ItemId, LOOK_AHEAD, NEW_GOES, kindOf, nowOn } from '../../training';
import { AlgLine, Button, Facts, Icon, IconButton, List, Row, Sheet, turnText } from '../../ui';
import { Trainer } from '../coach/Trainer';
import { WalkPage } from '../coach/WalkPage';
import { tenths } from '../numbers';
import { Dots } from './Dots';
import { PairTrainer } from './F2l';
import { LookAhead } from './LookAhead';

/** One thing to practice: `train/case/` and its item, encoded, such as `oll:27`, `f2l:top-front%2Fright-r`, `look:ahead` or `f2l:back`. */
export function CasePage({ params }: PageProps) {
  const training = useApp().training.value;
  const router = useRouter();
  const [coached, setCoached] = useState<Coached | null>(null);
  const item = training?.catalogue.find(({ id }) => id === params.id)?.id;
  // Not a case, but something to practice all the same: the pairs without a stop.
  if (training && params.id === LOOK_AHEAD) return <LookAhead training={training} />;
  // Nor is this one: a pair for a back slot, put in without turning the cube.
  if (training && params.id === BACK_SLOTS) return <PairTrainer training={training} item={BACK_SLOTS} />;
  if (!training || !item) return <Page back>{null}</Page>;
  if (kindOf(item) === 'f2l') return <PairTrainer training={training} item={item} />;
  const now = coached?.practice.task.value?.item;
  return coached ? <Trainer coached={coached} corner={<Dots practice={coached.practice} item={now && bracketIn(now) ? now : item} />} onOver={() => setCoached(null)} />
    : <CaseLesson training={training} item={item} onPractise={() => setCoached(practiceOf(training, item))} onKnown={() => router.back()} />;
}

/** One case until it goes right, the part that keeps going wrong first. After the first of two looks, the corners it leaves come next. */
function practiceOf(training: Training, item: ItemId): Coached {
  const part = habitOf(item, training.goesAt(item), training.taught.peek())?.part;
  // The perm that's next on the path is learned the way it's due there.
  const step = nowOn(training.path.peek());
  if (!part && step?.item === item) return training.learnOn(step);
  if (!part && !firstLookOf(item)) return training.learn(item);
  const goes = training.tasksFor({ part: 'new', items: [item], goes: NEW_GOES, seconds: 0, why: '' });
  // From the middle of an algorithm there's only one side it can go on from.
  if (part) return training.practise({ next: partFirst(part, goes), coach: { straight: (one) => bracketIn(one) > 0 } });
  const coached: Coached = training.practise({ next: withCorners(goes, () => coached.practice.made, (corners) => training.knows.peek().includes(corners)) });
  return coached;
}

/** A last-layer case before it's practised: what to look for, and how it goes. */
export function CaseLesson({ training, item, onPractise, onKnown }: {
  training: Training; item: ItemId; onPractise: () => void; /** They said they know it already. */ onKnown: () => void;
}) {
  const { link } = useApp();
  const [preferred, taught] = [training.preferred.value[item], training.taught.value[item]];
  const known = training.knows.value;
  const skill = training.skills.value.get(item)!;
  const [walks, notes] = useMemo(() => {
    const knows = (id: CaseId) => known.includes(itemOf(caseOf(id).step as 'oll' | 'pll', id));
    return [[caseWalk(item, taught, knows)], caseNotes(item, taught, knows)];
  }, [item, taught, known, skill]);
  const [choosing, setChoosing] = useState(false);
  // Until the first go there's only their word for it, unless a solve showed it done some other way: then there's nothing to say.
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
    ...(seeMs !== null && turnMs !== null ? [{ name: 'Looking', value: tenths(seeMs) }, { name: 'Turning', value: tenths(turnMs) }] : []),
    ...(record?.wrong ? [{ name: 'Wrong', value: `${record.wrong}×` }] : []),
  ];
  const canSay = !goes && !skill.times && !skill.otherWay;
  const title = kindOf(item) === 'pll' ? `${notes.name} perm` : /^\d/.test(notes.name) ? `OLL ${notes.name}` : notes.name;
  return (
    <WalkPage walks={walks} lesson={(player) => <Notes name={title} notes={notes} player={player} />} action={<Button onPress={practise}>Practice</Button>}
      corner={<IconButton icon="more" label="More about this case" onPress={() => setChoosing(true)} />}>
      {/* Everything that isn't the case and its algorithm: their numbers, the other algorithms, and their word for knowing it. */}
      <Sheet open={choosing} onClose={() => setChoosing(false)} label={title}>
        <Facts facts={facts} />
        {/* The one with the tick is what's taught, here and in every session. */}
        {all.length > 1 && (
          <List>
            {all.map(({ key, chunks, about }) => (
              <Row key={key} detail={key === better ? <span class="case-better" data-step={kindOf(item)}>{about}</span> : about} onPress={() => choose(key)}
                after={<span class="case-mark">{key === theirs && <span class="small second">Yours</span>}{key === chosen && <Icon name="check" />}</span>}>
                <span class="case-choice">{chunks.map(({ text }, i) => <span key={i}>{namedBy(text) && <small class="case-trigger">{namedBy(text)!.short}</small>}{turnText(text)}</span>)}</span>
              </Row>
            ))}
          </List>
        )}
        <div class="case-keep">
          {better && theirs && <Button kind="quiet" onPress={() => choose(theirs)}>Keep mine</Button>}
          {canSay && <Button kind="quiet" onPress={() => { setChoosing(false); know(); }}>{isKnown ? 'I don’t know it' : 'I know it'}</Button>}
        </div>
      </Sheet>
    </WalkPage>
  );
}

/**
 * The page of someone learning this algorithm with the cube in their hands: its name, and the algorithm as large as fits,
 * a bracket after another, broken only between brackets, a trigger's name small above its bracket. Nothing is written
 * beside it: what the case looks like is the cube's to show. Tapping a turn plays from its bracket.
 */
function Notes({ name, notes: { parts }, player }: { name: string; notes: CaseNotes; player: Player }) {
  const at = player.at.value;
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, { turns }) => sum + turns.length, 0));
  return (
    <div class="case">
      <h1 class="result">{name}</h1>
      <AlgLine groups={parts.map(({ turns }) => turns)} at={at < 0 ? undefined : at} lines={isShort() ? 2 : 3} least={28} most={34}
        onTurn={(turn) => player.look(starts.findLast((start) => start <= turn)!)} />
    </div>
  );
}

/** A short screen keeps the cube big: the algorithm stands on two lines at most there, a little smaller if it's long. */
const isShort = () => typeof innerHeight === 'number' && innerHeight < 700;
