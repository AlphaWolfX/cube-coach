import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Aim } from '../../app/aim';
import { type Coached, type Round, type Summary, patternsOf } from '../../app/coached';
import { caseIn, firstLookOf, open } from '../../app/coaches';
import { useApp } from '../../app/context';
import { useStrip, useBack, useCube, useHeld, useHighlight, useImmersive, useNextTurn } from '../../app/hooks';
import { Page } from '../../app/Pages';
import { showPieces } from '../../app/player';
import type { Practice } from '../../app/practice';
import { type Story, countOf } from '../../app/walks';
import { plural } from '../../app/words';
import { SOLVING_HOLD } from '../../cube/hold';
import { SLOTS } from '../../f2l';
import { caseOf, edgeLook, nameOf } from '../../lastlayer';
import { type Attempt, type ItemId, howTo, isLastLayer, kindOf, paceFor } from '../../training';
import { AlgLine, Button, CubeStage, IconButton, NumberDisplay, TurnStrip, nextSpoken, turnSpoken, turnText } from '../../ui';
import type { Highlight } from '../../view3d';
import { tenths } from '../numbers';
import { Alg, ConnectButton, Headline, Words } from './parts';
import { WalkPage } from './WalkPage';

/** How long the last result stays before the page goes on. */
const LAST_MS = 1_000;
/** Nothing in colour: the cube is still there, but it gives nothing away. */
const HIDDEN: Highlight = { pieces: [] };

export interface TrainerProps {
  coached: Coached;
  /** In the top right corner while nothing is running. */
  corner?: ComponentChildren;
  /** At the bottom at the same time: what the next one should be like. */
  choice?: ComponentChildren;
  /** Some of `choice` works without a cube, too. */
  always?: boolean;
  /** What it's for, said before the first one. */
  why?: string;
  /** The cases this is about, with what to get each to: said before the first go at each, and after every one. */
  aims?: readonly Aim[];
  /** The one thing to do differently, said each time it's their turn. */
  tip?: string;
  /** How many turns they needed for it in the solve it comes from. */
  used?: number;
  /** There's nothing left to do. */
  onOver?: () => void;
}

/** One go after another on the real cube, with a coach: set it up, look, do it, and see how it went. */
export function Trainer({ coached, corner, choice, always, why, aims, tip, used, onOver }: TrainerProps) {
  const { link, picture } = useApp();
  const { practice, hint } = coached;
  const phase = practice.phase.value;
  const story = coached.story.value;
  const isChoosing = practice.asks.value;
  const way = practice.choice.value;
  const [idea, hinted] = [coached.idea.value, hint.value];
  useCube(coached);
  useNextTurn(() => coached.next.value);
  // On the way to a last layer case every color is there, so that it's seen how the cube is held.
  const isSetUp = phase === 'setup' && !!practice.task.value && isLastLayer(practice.task.value.item);
  useHighlight(practice.hidden.value ? HIDDEN : isSetUp ? null : (coached.summary.value ?? idea ?? hinted ?? coached.missed.value)?.lit ?? coached.lit.value);
  useImmersive(phase === 'turning');
  useEffect(() => { if (hinted) void showPieces(picture.live, hinted.about, hinted.lit.colour); }, [hinted]);
  useEffect(() => {
    if (phase !== 'finished') return;
    // The last result should be read, too.
    const timer = setTimeout(() => onOver?.(), coached.last.peek() ? LAST_MS : 0);
    return () => clearTimeout(timer);
  }, [phase]);

  const next = <IconButton icon="next" label="Next one" onPress={() => coached.skip()} />;
  const last = coached.last.value;
  const summary = coached.summary.value;
  const task = practice.task.value;
  const alone = <Button onPress={() => coached.again('alone')}>Try it alone</Button>;
  /** After a go that could be better. */
  const onward = task?.mode === 'blind' ? <Button onPress={() => coached.again()}>Try it again</Button>
    : <Ways again onAlone={() => coached.again('alone')} onLed={() => coached.again('led')} />;
  if (story && practice.stays.value) return <LookBack coached={coached} story={story} corner={next} action={onward} />;
  if (link.status.value !== 'on') {
    return (
      <Page back action={<ConnectButton />}>
        <CubeStage label="Your cube" />
        <div class="coach coach-go">
          {link.problem.value ? <Words quiet>{link.problem.value}</Words> : <Before coached={coached} why={why || aims?.[0].why} aim={aims?.[0]} />}
          {always && <div class="coach-choice">{choice}</div>}
        </div>
      </Page>
    );
  }

  const isRunning = phase === 'ready' || phase === 'turning';
  // It has just been done, and what there is to say about it is on its way.
  const isWaiting = phase === 'done' && practice.stays.value;
  /** An algorithm has nothing to compare, only how it went. */
  const isMissed = isWaiting && !!last && !last.ok && isLastLayer(last.item);
  /** What comes next is the same once more, without any help. Its turns are only in view until the way there is: that has its own. */
  const isAlone = !!summary && isWaiting;
  const isLearning = task?.mode === 'learn' && isLastLayer(task.item);
  return (
    <Page back
      corner={phase === 'ready' || practice.problem.value || isWaiting ? next
        : phase === 'turning' ? <IconButton icon="again" label="Start over" onPress={() => coached.again(way === 'led' ? way : null)} /> : corner}
      action={isMissed ? onward : isAlone ? alone : !isRunning ? !isWaiting && choice
        : isChoosing ? <Ways onAlone={() => { practice.choice.value = 'alone'; }} onLed={() => { practice.choice.value = 'led'; }} />
          : isLearning ? <Button kind="quiet" onPress={() => coached.fromMemory()}>Hide the alg</Button>
            : way !== 'led' && task?.mode !== 'learn' && coached.canAsk.value && <Helpers coached={coached} />}>
      <CubeStage label="Your cube" />
      <div class="coach coach-go">
        {isRunning ? <Running coached={coached} tip={tip} aims={aims} isChoosing={isChoosing} />
          : summary && phase !== 'setup' ? <Learned summary={summary} used={summary.used ?? used} isAlone={isAlone} />
            : isMissed ? <Words headline={<Headline now="Not yet." />}>{practice.remark.value || lookOf(last.item)}</Words>
              : <Setup coached={coached} why={why} aims={aims} />}
      </div>
    </Page>
  );
}

/** Alone, or with a thought for every turn. */
const Ways = ({ again, onAlone, onLed }: { again?: boolean; onAlone: () => void; onLed: () => void }) => (
  <>
    <Button kind="beside" onPress={onAlone}>{again ? 'Try it again' : 'Try it myself'}</Button>
    <Button onPress={onLed}>Better way</Button>
  </>
);

/** What they can also say, but without a sound. The same as in a solve. */
function Helpers({ coached }: { coached: Coached }) {
  const isHelping = coached.wants.value === 'help';
  // In a cross and in a pair, all there is to see is in view by then.
  if (isHelping && coached.byIdea.value) return <Button kind="quiet" onPress={() => coached.hide()}>Hide</Button>;
  return (
    <>
      <Button kind="quiet" disabled={!coached.canHint.value} onPress={() => void coached.giveHint()}>Hint</Button>
      <Button kind="quiet" onPress={() => (isHelping ? coached.stopHelp() : coached.help())}>{isHelping ? 'Whole alg' : 'Help'}</Button>
    </>
  );
}

const nameIn = (item: ItemId) => (isLastLayer(item) ? `${nameOf(caseIn(item))}${kindOf(item) === 'pll' ? ' perm' : ''}` : '');
/** The first of two looks has any corners, so only its edges can be told. */
const lookOf = (item: ItemId) => (!isLastLayer(item) ? '' : firstLookOf(item) ? edgeLook(firstLookOf(item)!).see : caseOf(caseIn(item)).look);

/** They were shown the turns: what to remember. An algorithm in its patterns, a pair in one breath, a cross by its turns. */
function Learned({ summary: { item, walk }, used, isAlone }: { summary: Summary; used?: number; isAlone: boolean }) {
  const turns = countOf(walk);
  const kind = kindOf(item);
  return (
    <>
      {isLastLayer(item) ? <Words headline={<Headline now={nameIn(item)} />}>{lookOf(item)}</Words>
        : <Words headline={<Headline now={`${plural(turns, 'turn')}.`} before={used && used > turns ? `You used ${used}.` : ''} />}>{walk.recap}</Words>}
      <div class="coach-keep">
        {kind !== 'f2l' && kind !== 'look' && <AlgLine groups={patternsOf(kind, walk)} />}
        <p class="body second centre" role="status">{isAlone ? 'Now alone.' : ''}</p>
      </div>
    </>
  );
}

/** How the last one went, or what comes next, and the way there. */
function Setup({ coached, why, aims }: { coached: Coached; why?: string; aims?: readonly Aim[] }) {
  const { practice } = coached;
  const held = useHeld();
  const last = coached.last.value;
  const { value: task } = practice.task;
  const turns = useStrip(practice.setup.value);
  const { back, write } = useBack(turns[0]);
  const { value: twice } = coached.twice;
  // A middle turn takes the centers along, so it's only held like that at the beginning.
  const hold = useHoldAsked(turns.length > 0 && !twice?.done);
  const aimAt = (item?: ItemId) => aims?.find((one) => one.item === item);
  const isDone = practice.phase.value === 'done';
  const [{ value: learning }, { value: summary }] = [coached.learning, coached.summary];
  const name = task?.mode === 'learn' ? nameIn(task.item) : '';
  // The last go went right with its turns in view, and that's in the dots.
  const isNamed = !!name && (!last || (last.item === task!.item && last.ok));
  const isAgain = !name && !!summary && summary.item === task?.item;
  return (
    <>
      {practice.problem.value ? <Words quiet>{practice.problem.value}</Words>
        : twice && back ? <Words wrong>{`Undo with ${back.middle || back.wide ? write(back) : back.text}`}</Words>
          : isAgain ? <Words headline={<Headline now={nameIn(summary.item) || `${plural(countOf(summary.walk), 'turn')}.`} />}>{hold || 'Set it up again, then alone.'}</Words>
            : last && !isNamed ? <Result coached={coached} last={last} aim={aimAt(last.item)} line={hold} />
              : <Before coached={coached} why={why} aim={aimAt(task?.item)} line={twice ? hold || timesLeft(twice) : setUp(hold)} />}
      {isDone && !isLastLayer(task!.item) && !task!.bpm ? <Made turns={coached.made.value} needed={coached.needed.value} />
        : twice ? <Alg patterns={twice.patterns} done={twice.done} wrong={turns[0]?.wrong} />
          // The algorithm isn't beside these: they're other turns, and it would look as if it were wrong.
          : learning ? <div class="coach-alg" data-step><TurnStrip turns={turns} /></div> : <TurnStrip turns={turns} />}
      {turns.length > 0 && <p class="sr" role="status">{nextSpoken(turns)}</p>}
    </>
  );
}

/** These turns aren't the algorithm yet. */
const setUp = (hold: string) => (hold ? `Set it up: ${hold[0].toLowerCase()}${hold.slice(1)}` : 'Set it up first.');

/** Done twice or three times, it brings the cube back. */
const timesLeft = ({ left, of }: Round) => (left < of ? 'Once more.' : of === 2 ? 'Twice brings it back.' : 'Three times bring it back.');

/** How to hold it, while it isn't held like that. */
function useHoldAsked(matters: boolean, front = SOLVING_HOLD.front): string {
  const { link } = useApp();
  const hold = link.hold.value;
  return matters && !(hold?.up === SOLVING_HOLD.up && hold.front === front) ? 'Yellow up, green facing you' : '';
}

/** What it's about: its name, as long as they needn't find that out themselves, or how long it takes them and how long it may. */
function Before({ coached: { practice }, why = '', aim, line = '' }: { coached: Coached; why?: string; aim?: Aim; line?: string }) {
  const { value: task } = practice.task;
  const isOpen = aim ? aim.trouble !== 'seeing' : !!task && (task.mode === 'learn' || task.mode === 'help' || !!practice.choice.value);
  const name = isOpen ? nameIn(aim?.item ?? task!.item) : '';
  if (name) return <Words headline={<Headline now={name} />}>{line}</Words>;
  if (aim?.trouble === 'wrong') return <Words headline={<Headline now={`${aim.figure!.value} of ${aim.figure!.of} wrong.`} />}>{line}</Words>;
  if (aim) return <Words headline={<Headline from={`${tenths(aim.usualMs)} →`} now={tenths(aim.targetMs)} />}>{line}</Words>;
  return <Words>{line || (practice.goes.value ? '' : why)}</Words>;
}

function Result({ coached, last, aim, line }: { coached: Coached; last: Attempt; aim?: Aim; line: string }) {
  const { story: { value: story }, missed, practice } = coached;
  const text = missed.value?.text || practice.remark.value || line;
  const of = (headline: Parameters<typeof Headline>[0]) => <Words headline={<Headline {...headline} />}>{text}</Words>;
  if (aim && last.ok && last.seeMs !== null && (!story || story.fine)) return of({ now: `${tenths(last.seeMs + last.turnMs)} s.`, before: `Target ${tenths(aim.targetMs)}.` });
  if (story) return of(countsOf(coached, story));
  if (last.bpm) {
    const { ok, missed: beats = 0 } = last;
    return of({ now: !ok ? 'Not finished.' : beats ? `${plural(beats, 'stop')}.` : 'No stops.', before: PACE_NEXT[paceFor(last)] });
  }
  if (!isLastLayer(last.item)) return <Words>{text}</Words>;
  // What it says then is whose algorithm that was.
  if (last.mistake?.kind === 'other') return <Words>{text}</Words>;
  if (!last.ok) return of({ now: 'Not yet.' });
  return of({ now: `${tenths((last.seeMs ?? 0) + last.turnMs)} s.`, before: last.seeMs === null ? '' : `${tenths(last.seeMs)} s looking.` });
}

/** What the pace does after a go to it. */
export const PACE_NEXT = { faster: 'Faster next.', same: '', slower: 'Slower next.' };

/** Looking and turning. */
function Running({ coached, tip, aims, isChoosing }: { coached: Coached; tip?: string; aims?: readonly Aim[]; isChoosing: boolean }) {
  const { training } = useApp();
  const { practice, alg } = coached;
  const held = useHeld();
  const task = practice.task.value!;
  const goes = practice.goes.value;
  const brief = useMemo(() => howTo(task, training.value!.attempts), [task, goes]);
  const isLast = isLastLayer(task.item);
  const isReady = practice.phase.value === 'ready';
  const hold = useHoldAsked(isLast && isReady && !!alg.value);
  const [next] = practice.hint.value;
  const said = coached.idea.value ?? coached.hint.value;
  const aim = aims?.find((one) => one.item === task.item && !practice.attempts.some(({ item }) => item === task.item));
  /** There to be read before the first turn: what a new case looks like, or what costs them so much. */
  const first = !isReady ? '' : task.mode === 'learn' || aim?.trouble === 'new' ? lookOf(task.item) : tip || (aim?.trouble === 'turns' && !isLast ? aim.why : brief);
  const { back, write } = useBack(next);
  const isWrong = !!back || said?.wrong;
  const text = back ? `Undo with ${write(back)}` : hold || (task.mode === 'learn' && first) || said?.text || first;
  // Whoever is learning one always sees what it's called.
  const name = task.mode === 'learn' || task.named ? nameIn(task.item) : '';
  return (
    <>
      <Words headline={name && <Headline now={name} />} look={isWrong || hold || text !== said?.text ? '' : said.look} wrong={isWrong}>{text}</Words>
      {alg.value ? <Alg patterns={alg.value.patterns} done={alg.value.done} wrong={next?.wrong} /> : task.bpm ? <Beat bpm={task.bpm} />
        : isLast ? !isChoosing && <Clock practice={practice} isReady={isReady} /> : <Made turns={coached.made.value} needed={coached.needed.value} />}
      {next && <p class="sr" role="status">{nextSpoken([{ ...next, text: write(next) }])}</p>}
    </>
  );
}

/** A place for every turn it takes, filled as they're made. */
function Made({ turns, needed }: { turns: readonly string[]; needed: number }) {
  const count = Math.max(needed, turns.length);
  return (
    <div class="made number" role="img" data-many={count > 5 || undefined} style={{ '--count': Math.min(count, 8) }}
      aria-label={`${needed} turns.${turns.length ? ` You made ${turns.map(turnSpoken).join(', ')}` : ''}`}>
      {Array.from({ length: count }, (_, i) => <span key={i} data-made={i < turns.length || undefined}>{turnText(turns[i] ?? '')}</span>)}
    </div>
  );
}

/** The four pairs, filled as they go in. The one that's due shows the beat. */
function Beat({ bpm }: { bpm: number }) {
  const { link } = useApp();
  const done = SLOTS.length - open(link.state.value).length;
  return (
    <div class="beat" role="img" aria-label={`${done} of ${SLOTS.length} pairs`} style={{ '--beat': `${60 / bpm}s` }}>
      {SLOTS.map((_, i) => <span key={i} data-state={i < done ? 'done' : i === done ? 'due' : undefined} />)}
    </div>
  );
}

/** How long it takes to see what to do, and to turn it. */
function Clock({ practice, isReady }: { practice: Practice; isReady: boolean }) {
  return (
    <div class="clock">
      <NumberDisplay size="result" running={isReady} read={() => tenths(practice.spent.seeing)} label="Seconds spent looking" />
      <NumberDisplay size="result" running={!isReady} read={() => tenths(practice.spent.turning)} label="Seconds spent turning" />
      <span class="small second">Looking</span>
      <span class="small second">Turning</span>
    </div>
  );
}

/** The last go against a better one. It opens on the one thing to learn from it. */
function LookBack({ coached, story, corner, action }: { coached: Coached; story: Story; corner: ComponentChildren; action: ComponentChildren }) {
  const { link } = useApp();
  const { walks } = coached;
  const { yours, better, used, best } = story;
  return (
    <WalkPage walks={walks.value} corner={corner}
      sides={yours && better ? { yours, used, better, best } : undefined}
      headline={<Headline {...countsOf(coached, story)} />}
      action={link.status.value === 'on' ? action : <ConnectButton />} />
  );
}

/** How many turns it takes, and how many it took. A cross is as good as its plan. Tapping either plays it. */
function countsOf(coached: Coached, { best, used, left, fine, yours, better }: Story): Parameters<typeof Headline>[0] {
  const { value: last } = coached.last;
  const isCross = !!last && kindOf(last.item) === 'cross';
  return {
    now: `${plural(best, 'turn')}.`, onNow: better ? () => coached.look(better) : undefined,
    before: left ? `${left} to go.` : isCross && fine && last.planned !== undefined ? `You planned ${last.planned}.` : used > best ? `You used ${used}.`
      : isCross ? 'All planned.' : 'Perfect.',
    onBefore: yours ? () => coached.look(yours) : undefined,
  };
}
