import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Aim } from '../../app/aim';
import type { Coached } from '../../app/coached';
import { open } from '../../app/coaches';
import { useApp } from '../../app/context';
import { useCube, useHeld, useHighlight, useImmersive, useNextTurn } from '../../app/hooks';
import { Page } from '../../app/Pages';
import { showPieces } from '../../app/player';
import type { Practice } from '../../app/practice';
import { type Story, countIn } from '../../app/walks';
import { plural } from '../../app/words';
import { SOLVING_HOLD } from '../../cube/hold';
import { SLOTS } from '../../f2l';
import { type Attempt, type ItemId, howTo, isLastLayer, wasTooFast } from '../../training';
import { Button, CubeStage, IconButton, NumberDisplay, TurnStrip, nextSpoken, turnSpoken, turnText } from '../../ui';
import type { Highlight } from '../../view3d';
import { tenths } from '../numbers';
import { ConnectButton, Headline, Line, WalkTurns } from './parts';
import { WalkPage } from './WalkPage';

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
  /** There's a better way than theirs, so before every go they choose: to try it, or to be led through it. */
  offer?: boolean;
  /** There's nothing left to do. */
  onOver?: () => void;
}

/** One go after another on the real cube, with a coach: set it up, look, do it, and see how it went. */
export function Trainer({ coached, corner, choice, always, why, aims, tip, offer, onOver }: TrainerProps) {
  const { link, picture } = useApp();
  const { practice, shown, hint } = coached;
  const phase = practice.phase.value;
  const story = coached.story.value;
  /** What they chose. It holds for a go that starts over, too, but one they tried alone is theirs to choose again. */
  const [way, setWay] = useState<'alone' | 'led' | null>(null);
  const again = (chosen: typeof way) => {
    setWay(chosen);
    practice.again();
  };
  const [idea, hinted] = [coached.idea.value, hint.value];
  useCube(coached);
  useNextTurn(() => coached.next.value);
  useHighlight(practice.hidden.value ? HIDDEN : (idea ?? hinted)?.lit ?? coached.lit.value);
  useImmersive(phase === 'turning');
  // It's chosen anew for every go.
  useEffect(() => { if (phase === 'done') setWay(null); }, [phase]);
  useEffect(() => { if (hinted) void showPieces(picture.live, hinted.about, hinted.lit.colour); }, [hinted]);
  useEffect(() => { if (phase === 'finished') onOver?.(); }, [phase]);
  useEffect(() => { if (phase === 'ready' && way === 'led') void practice.show(true); }, [phase, way]);
  const isChoosing = !!offer && phase === 'ready' && !way;
  useEffect(() => {
    practice.asks.value = isChoosing;
    return () => { practice.asks.value = false; };
  }, [practice, isChoosing]);

  const next = <NextOne onPress={() => { setWay(null); practice.skip(); }} />;
  const last = coached.last.value;
  /** After a go that could be better: they've just been shown it, or they choose once more. */
  const onward = last?.helped ? <Button onPress={() => again('alone')}>Try it alone</Button>
    : practice.task.value?.mode === 'blind' ? <Button onPress={() => again(null)}>Try it again</Button>
      : <Ways again onAlone={() => again('alone')} onLed={() => again('led')} />;
  if (story && practice.stays.value) return <LookBack coached={coached} story={story} corner={next} action={onward} />;
  if (link.status.value !== 'on') {
    return (
      <Page back action={<ConnectButton />}>
        <CubeStage label="Your cube" />
        <div class="coach">
          {aims && !practice.goes.value && !link.problem.value && <Before aim={aims[0]} />}
          <Line quiet={!!link.problem.value}>{link.problem.value || why || (practice.goes.value ? '' : aims?.[0].why)}</Line>
          {always && <div class="coach-choice">{choice}</div>}
        </div>
      </Page>
    );
  }

  const isRunning = phase === 'ready' || phase === 'turning';
  // It has just been done, and what there is to say about it is on its way.
  const isWaiting = phase === 'done' && practice.stays.value;
  /** An algorithm has nothing to compare, only how it went. */
  const isOver = isWaiting && !!last && isLastLayer(last.item);
  return (
    <Page back
      corner={phase === 'ready' || practice.problem.value || isOver ? next
        : phase === 'turning' ? <IconButton icon="again" label="Start over" onPress={() => again(way === 'led' ? way : null)} /> : !isWaiting && corner}
      action={isOver ? onward : !isRunning ? !isWaiting && choice : isChoosing ? <Ways onAlone={() => setWay('alone')} onLed={() => setWay('led')} />
        : way !== 'led' && coached.canShow.value && <Button kind="quiet" onPress={() => void practice.show()}>Show me</Button>}>
      <CubeStage label="Your cube" />
      <div class="coach">
        {isRunning ? <Running coached={coached} tip={tip} isChoosing={isChoosing} />
          : isOver ? <Learned coached={coached} last={last} /> : phase === 'done' && !story && shown.value ? <><Line /><WalkTurns walk={shown.value.walk} at={shown.value.done} /></>
            : <Setup coached={coached} why={why} aims={aims} />}
      </div>
    </Page>
  );
}

/** Alone, or with a hint and an idea for every turn. */
const Ways = ({ again, onAlone, onLed }: { again?: boolean; onAlone: () => void; onLed: () => void }) => (
  <>
    <Button kind="beside" onPress={onAlone}>{again ? 'Try it again' : 'Try it myself'}</Button>
    <Button onPress={onLed}>Better way</Button>
  </>
);

const NextOne = ({ onPress }: { onPress: () => void }) => <IconButton icon="next" label="Next one" onPress={onPress} />;

/** An algorithm they were taken through once more in one look: what to know the case by, and its patterns. Or one that didn't work out. */
function Learned({ coached, last }: { coached: Coached; last: Attempt }) {
  const walk = coached.shown.value?.walk;
  return (
    <>
      {!last.helped && <Headline now="Not yet." />}
      <Line>{walk?.ideas.find(({ about }) => about.length)?.look}</Line>
      {walk && <WalkTurns walk={walk} at={countIn(walk)} />}
    </>
  );
}

/** How the last one went, and the way to the next. */
function Setup({ coached, why = '', aims }: { coached: Coached; why?: string; aims?: readonly Aim[] }) {
  const { practice } = coached;
  const held = useHeld();
  const last = coached.last.value;
  const turns = practice.setup.value.map((turn) => ({ ...turn, text: held(turn.text), ...(turn.whole && { whole: held(turn.whole) }) }));
  const hold = useHoldAsked(turns.length > 0);
  const aimAt = (item?: ItemId) => aims?.find((one) => one.item === item);
  // On to another case: from here on it's about that one.
  const aim = practice.phase.value === 'setup' ? aimAt(practice.task.value?.item) : undefined;
  const next = aim && !practice.attempts.some(({ item }) => item === aim.item) ? aim : null;
  const isResult = !next && last && (coached.story.value || last.mode !== 'learn');
  return (
    <>
      {next ? <Before aim={next} /> : isResult && <Result coached={coached} last={last} aim={aimAt(last.item)} />}
      <Line>{practice.problem.value || (isResult ? practice.remark.value : '') || hold || (next ? next.why : practice.goes.value ? '' : why)}</Line>
      <TurnStrip turns={turns} />
      {turns.length > 0 && <p class="sr" role="status">{nextSpoken(turns)}</p>}
    </>
  );
}

/** How to hold it, while it isn't held like that. */
function useHoldAsked(matters: boolean, front = SOLVING_HOLD.front): string {
  const { link } = useApp();
  const hold = link.hold.value;
  return matters && !(hold?.up === SOLVING_HOLD.up && hold.front === front) ? 'Yellow up, green facing you' : '';
}

/** How long a case takes them, and how long it may, or how often it went wrong. */
const Before = ({ aim: { trouble, figure, usualMs, targetMs } }: { aim: Aim }) => (trouble === 'wrong' ? <Headline now={`${figure!.value} of ${figure!.of} wrong.`} />
  : <Headline now={`${tenths(usualMs)} s.`} before={`Target ${tenths(targetMs)}.`} />);

function Result({ coached, last, aim }: { coached: Coached; last: Attempt; aim?: Aim }) {
  const story = coached.story.value;
  if (aim && last.ok && last.seeMs !== null && (!story || story.fine)) return <Headline now={`${tenths(last.seeMs + last.turnMs)} s.`} before={`Target ${tenths(aim.targetMs)}.`} />;
  if (story) return <Counts coached={coached} story={story} />;
  if (last.bpm) {
    const { ok, missed = 0 } = last;
    return <Headline now={!ok ? 'Not finished.' : missed ? `${plural(missed, 'stop')}.` : 'No stops.'} before={wasTooFast(last) ? 'Slower next.' : 'Faster next.'} />;
  }
  if (!isLastLayer(last.item)) return null;
  if (!last.ok) return <Headline now="Not yet." />;
  return <Headline now={`${tenths((last.seeMs ?? 0) + last.turnMs)} s.`} before={last.seeMs === null ? '' : `${tenths(last.seeMs)} to see it.`} />;
}

/** Looking and turning. */
function Running({ coached, tip, isChoosing }: { coached: Coached; tip?: string; isChoosing: boolean }) {
  const { training } = useApp();
  const { practice, shown, idea, hint } = coached;
  const held = useHeld();
  const task = practice.task.value!;
  const goes = practice.goes.value;
  const brief = useMemo(() => howTo(task, training.value!.attempts), [task, goes]);
  const isLast = isLastLayer(task.item);
  const isReady = practice.phase.value === 'ready';
  const hold = useHoldAsked(isLast && isReady && !!shown.value);
  const [next] = practice.hint.value;
  const look = (idea.value ?? hint.value)?.look;
  const text = next?.wrong ? `Undo with ${held(next.text)}` : hold || (idea.value ?? hint.value)?.text || (isReady ? tip || brief : '');
  return (
    <>
      {look !== undefined && <p class="coach-look centre second">{next?.wrong || hold ? '' : turnText(look).replaceAll('-', '\u2011')}</p>}
      <Line wrong={next?.wrong}>{text}</Line>
      {shown.value ? <WalkTurns walk={shown.value.walk} at={shown.value.done} /> : task.bpm ? <Beat bpm={task.bpm} />
        : isLast ? !isChoosing && <Clock practice={practice} isReady={isReady} /> : <Made turns={coached.made.value} needed={coached.needed.value} />}
      {next && <p class="sr" role="status">{nextSpoken([{ ...next, text: held(next.text) }])}</p>}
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

/** The four pairs, filled as they go in. If the sound is off, the one that's due shows the beat. */
function Beat({ bpm }: { bpm: number }) {
  const { link, settings } = useApp();
  const done = SLOTS.length - open(link.state.value).length;
  return (
    <div class="beat" role="img" aria-label={`${done} of ${SLOTS.length} pairs`} data-silent={!settings.cues.value.sound || undefined} style={{ '--beat': `${60 / bpm}s` }}>
      {SLOTS.map((_, i) => <span key={i} data-state={i < done ? 'done' : i === done ? 'due' : undefined} />)}
    </div>
  );
}

/** How long it takes to see what to do, and to turn it. */
function Clock({ practice, isReady }: { practice: Practice; isReady: boolean }) {
  return (
    <div class="clock">
      <NumberDisplay size="result" running={isReady} read={() => tenths(practice.spent.seeing)} label="Seconds to see it" />
      <NumberDisplay size="result" running={!isReady} read={() => tenths(practice.spent.turning)} label="Seconds to turn it" />
      <span class="small second">Seeing</span>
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
      headline={<Counts coached={coached} story={story} />}
      action={link.status.value === 'on' ? action : <ConnectButton />} />
  );
}

/** How many turns it takes and how many it took. */
function Counts({ coached, story }: { coached: Coached; story: Story }) {
  const { best, used, left, yours, better } = story;
  return (
    <Headline now={`${plural(best, 'turn')}.`} onNow={better ? () => coached.look(better) : undefined}
      before={left ? `${left} to go.` : used > best ? `You used ${used}.` : coached.last.value?.helped ? '' : 'Spot on.'} onBefore={yours ? () => coached.look(yours) : undefined} />
  );
}
