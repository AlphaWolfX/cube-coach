import './Case.css';
import { Fragment } from 'preact';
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
import { Button, Facts, Icon, IconButton, List, Patterns, Row, Sheet, turnText } from '../../ui';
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
    const all = caseNotes(item, taught, knows);
    const habit = habitOf(item, training.goesAt(item), training.taught.peek());
    // How it goes is said once: a thought per bracket, in the line above them as each plays. The idea as a whole is only for one that has none of those.
    // What keeps going wrong for them is another matter, and stays in view.
    return [[caseWalk(item, taught, knows)], { ...all, idea: habit?.said ?? (all.parts.some(({ thought }) => thought) ? '' : all.idea) }];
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
  return (
    <WalkPage walks={walks} lesson={(player) => <Notes notes={notes} player={player} />} action={<Button onPress={practise}>Practice</Button>} corner={(
      <div class="case-corner">
        {!goes && !skill.times && !skill.otherWay && <Button kind="quiet" onPress={know}>{isKnown ? 'I don’t know it' : 'I know it'}</Button>}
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
              <span class="case-choice">{chunks.map(({ text }, i) => <span key={i}>{namedBy(text) && <small class="case-trigger">{namedBy(text)!.short}</small>}{turnText(text)}</span>)}</span>
            </Row>
          ))}
        </List>
        {better && theirs && <div class="case-keep"><Button kind="quiet" onPress={() => choose(theirs)}>Keep mine</Button></div>}
      </Sheet>
    </WalkPage>
  );
}

/** A line ends where a sentence does, unless one is longer than a line. */
function Sentences({ text }: { text: string }) {
  const sentences = turnText(text).split(/(?<=\.) /);
  if (sentences.some(({ length }) => length > 42)) return <span>{turnText(text)}</span>;
  return <span>{sentences.map((sentence, i) => <Fragment key={i}><span class="case-sentence">{sentence}</span>{' '}</Fragment>)}</span>;
}

/** What to look for, and the algorithm a bracket at a time. Tapping one plays it, and the line above says what to think there. */
function Notes({ notes: { name, see, idea, parts }, player }: { notes: CaseNotes; player: Player }) {
  const at = player.at.value;
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, { turns }) => sum + turns.length, 0));
  const now = at < 0 ? -1 : starts.findLastIndex((start) => start <= at);
  return (
    <div class="case">
      <h1 class="result">{name}</h1>
      <p class="case-see body" role="status"><Sentences text={parts[now]?.thought || see} /></p>
      {idea && <p class="case-idea second"><Sentences text={idea} /></p>}
      <div class="case-parts" data-playing={now >= 0 || undefined}>
        {parts.map(({ turns }, i) => (
          <button key={i} type="button" data-now={i === now || undefined} data-named={namedBy(turns) ? '' : undefined} onClick={() => player.look(starts[i])}>
            <Patterns groups={[turns]} size={24} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** The best reason, in the middle of a sentence. */
const firstOf = (reasons: string) => (reasons[0].toLowerCase() + reasons.slice(1)).split(',')[0];
