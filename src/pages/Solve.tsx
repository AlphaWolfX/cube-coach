import './Solve.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useStrip, useBack, useCube, useHeld, useHighlight, useImmersive, useListening, useNextTurn } from '../app/hooks';
import { Page } from '../app/Pages';
import { nextOnCube } from '../app/walks';
import { INSPECTION_MS } from '../solve/flow';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, Icon, List, NumberDisplay, RingTimes, Row, Segmented, Sheet, StepRing, type StepGroup, Toggle, TurnStrip, isPrime, nextSpoken, toast, turnText,
} from '../ui';
import { remove } from './changes';
import { CubeSign } from './CubeSign';
import { resultSpoken, resultText, tenths } from './numbers';
import { useReviewed } from './review/reviewed';
import { AlgTurns, ConnectButton } from './coach/parts';
import { CrossPlan } from './CrossPlan';
import { SolveSheet } from './SolveSheet';

/** The solved cube is only a solved cube for this long. Then it shows how the next scramble begins. */
const NEXT_AFTER_MS = 3_000;

/** One page for everything around a solve. What's on it follows what the cube does. */
export function SolvePage() {
  const { link, solving, stuck, library, settings, progress } = useApp();
  const router = useRouter();
  const held = useHeld();
  const [sheet, setSheet] = useState<'solve' | 'scramble' | 'coach' | null>(null);
  // Ready by the time anyone asks for the review.
  useReviewed(solving.finished.value?.id);
  useCube(solving);
  useHighlight(stuck.lit.value);
  useNextTurn(() => {
    if (stuck.next.value) return stuck.onCube();
    const [turn] = solving.turns.value;
    // Nothing is shown in a solve, but the picture has to know a turn of the middle layer when the hands make one.
    const next = turn ? nextOnCube(turn, []) : { ...nextOnCube(turn, []), unshown: stuck.onCube().unshown };
    return solving.screen.value === 'finished' ? { ...next, wait: NEXT_AFTER_MS } : next;
  });
  const { steps } = solving;
  const screen = solving.screen.value;
  useImmersive(screen === 'solving');

  // A sheet belongs to the screen it was opened on.
  useEffect(() => setSheet(null), [screen]);

  const status = link.status.value;
  const finished = solving.finished.value;
  // A deleted solve is gone before its sheet has slid away.
  const latest = useRef(finished);
  latest.current = finished ?? latest.current;
  const done = screen === 'finished' && finished;
  const timed = done || screen === 'ready' || screen === 'solving';
  const turns = useStrip(solving.turns.value);
  const review = (step?: number | StepGroup) => router.go(`review/${finished!.id}${step === undefined ? '' : `:${step}`}`);
  const open = done ? review : undefined;
  const compares = progress.usual.value !== null || solving.difference.value?.than === 'last try';

  /** Quietly there from the end of the scramble on. Nothing is said or shown until they ask. */
  const canAsk = screen === 'ready' || screen === 'solving';
  const isCoached = solving.isCoached.value;
  // Nothing else says that it's done: it isn't timed.
  useEffect(() => { if (solving.coached.value) toast('Solved'); }, [solving.coached.value]);
  const own = solving.own.value;
  /** Red more than once may mean that they never meant to follow it. */
  const isAstray = screen === 'scrambling' && turns.filter(({ wrong }) => wrong).length > 1;

  /** It doesn't count, and waits among the deleted ones for a while, in case that was a slip. */
  const cancel = () => {
    if (screen === 'ready') return solving.follow();
    const solve = solving.stop();
    if (solve) void remove(library, solve, 'Canceled').catch(() => {});
  };

  /** The one way to the coach, wherever the solve is. */
  const coach = status === 'on' && <Button kind="quiet" pressed={isCoached} onPress={() => setSheet('coach')}>{isCoached ? 'Coach on' : 'Coach'}</Button>;
  let action: ComponentChildren = null;
  const helping = stuck.helping.value;
  // With every step it helps already.
  if (canAsk && isCoached && settings.coaching.value === 'every') action = coach;
  else if (canAsk) {
    action = (
      <>
        {/* In the cross and in a pair, all there is to see is in view by then. */}
        {helping && stuck.byIdea.value ? <Button kind="quiet" onPress={() => stuck.hide()}>Hide</Button> : (
          <>
            <Button kind="quiet" onPress={() => void stuck.giveHint()}>Hint</Button>
            <Button kind="quiet" onPress={() => (helping ? stuck.stopHelp() : stuck.help())}>{helping ? 'Whole alg' : 'Help'}</Button>
          </>
        )}
        {coach}
      </>
    );
  } else if (isAstray) action = <Button kind="quiet" onPress={() => solving.goOwnWay()}>My own solve</Button>;
  else if (screen === 'own') action = <Button kind="quiet" onPress={() => solving.follow()}>Scramble for me</Button>;
  else if (status === 'on') {
    action = !done ? coach : (
      <>
        {done.scramble && <Button kind="beside" label="Retry the same scramble" onPress={() => solving.again(done)}>Retry</Button>}
        <Button onPress={() => review()}>Review</Button>
        {coach}
      </>
    );
  } else if (status !== 'unsupported') action = <ConnectButton />;

  return (
    <Page tabs corner={screen === 'solving' || (own && screen === 'ready') ? <Button kind="quiet" onPress={cancel}>Cancel</Button> : <CubeSign />} action={action}>
      <CubeStage label="Your cube" around={done ? (room) => <RingTimes data={steps} compare={compares} onStep={open} room={room} /> : null}
        ring={<StepRing data={steps} onStep={open} hidden={!timed} />} />
      <div class="solve" data-coached={isCoached || undefined}>
        {timed && !isCoached && (
          <NumberDisplay key="time" running={!done} note={done && done.penalty === '+2' && '+2'}
            read={() => (done ? resultText(done) : screen === 'solving' ? tenths(solving.elapsed()) : countdown(solving.inspectionLeft(), settings.inspection.peek()))}
            label={done ? `${resultSpoken(done)}. Change or delete` : screen === 'solving' ? 'Solving' : undefined}
            onPress={done ? () => setSheet('solve') : undefined} />
        )}
        {done && <div class="solve-after"><Difference /></div>}
        {screen === 'scrambling' && (
          <>
            {status === 'on' && !link.hold.value && <p class="body centre solve-hold">Yellow up, green facing you</p>}
            <TurnStrip turns={turns} onPress={() => setSheet('scramble')} />
          </>
        )}
        {canAsk && (stuck.name.value ? <WayOut /> : stuck.coming.value && <p class="solve-line solve-stuck body centre" role="status">{stuck.coming.value}</p>)}
        {(done || !timed) && <Line key={done ? done.id : ''} onReview={() => review()} />}
      </div>
      <p class="sr" role="status">
        {screen === 'scrambling' ? nextSpoken(turns) : screen === 'ready' ? 'Ready' : done ? `${resultSpoken(done)}. ${turns.length ? nextSpoken(turns) : ''}` : ''}
      </p>
      {latest.current && (
        <SolveSheet solve={latest.current} open={sheet === 'solve'} onClose={() => setSheet(null)}>
          <Facts facts={([5, 12] as const).filter((size) => progress.averages.solves.length >= size)
            .map((size) => ({ name: `Average of ${size}`, value: formatTime(progress.averages.at(size)) }))} />
        </SolveSheet>
      )}
      <Sheet open={sheet === 'coach'} onClose={() => setSheet(null)} label="Coach"><CoachChoices /></Sheet>
      <Sheet open={sheet === 'scramble'} onClose={() => setSheet(null)} label="Scramble">
        <WholeScramble />
        <Button onPress={() => { setSheet(null); solving.skip(); }}>New scramble</Button>
      </Sheet>
    </Page>
  );
}

const COACHING = [{ value: 'every', text: 'Every step' }, { value: 'next', text: 'What’s next' }, { value: 'stuck', text: 'When stuck' }] as const;
/** Everything about the coach in one place: whether it's there, whether it speaks, and how much it helps. */
function CoachChoices() {
  const { solving, stuck, settings } = useApp();
  const { coaching } = settings;
  const listening = useListening();
  const isOn = solving.isCoached.value;
  const { voice } = settings.cues.value;
  return (
    <div class="coach-choices">
      <List>
        <Row before={<Icon name="hint" />} detail="Not timed, not saved" after={<Toggle label="Coach" on={isOn} onChange={(on) => solving.coach(on)} />}>Coach</Row>
        <Row before={<Icon name={voice ? 'sound' : 'mute'} />} after={<Toggle label="Voice" on={voice} onChange={(on) => void listening.set(on).then(() => { if (on) stuck.sayAgain(); })} />}>Voice</Row>
      </List>
      <Segmented label="What the coach helps with" options={COACHING} value={coaching.value} onChange={(value) => { coaching.value = value; }} />
    </div>
  );
}

/** What stands where the time will be: zero, or the seconds of inspection that are left. */
function countdown(left: number | null, inspection: boolean): string {
  if (!inspection) return '0.0';
  const ms = left ?? INSPECTION_MS;
  return ms > 0 ? String(Math.ceil(ms / 1_000)) : '+2';
}

/** What comes next, for whoever asked: the idea, or the turns, which stay until they're done: all of them on one line, the one that's due highlighted. */
function WayOut() {
  const { stuck } = useApp();
  const held = useHeld();
  const [next, alg, hint, byIdea] = [stuck.next.value, stuck.alg.value, stuck.hint.value, stuck.byIdea.value];
  const { back, write } = useBack(next);
  // In the cross, the idea says which edge it's about.
  const name = byIdea && hint && !stuck.name.value.endsWith('pair') ? '' : stuck.name.value;
  // Before the first turn, with the coach on every step, there's a whole cross to think through.
  if (stuck.plan.value) return <CrossPlan />;
  return (
    <>
      <p class="solve-line solve-stuck body centre" role="status" data-wrong={!!back || undefined}>{back ? `Undo with ${turnText(write(back))}` : name}</p>
      <p class={`solve-line solve-hint body centre ${byIdea ? '' : 'second'}`} role="status">{back ? '' : turnText(hint)}</p>
      {alg && <div class="solve-alg"><AlgTurns patterns={alg.patterns} done={alg.done} wrong={next?.wrong} most={28} /></div>}
    </>
  );
}

/** How much faster or slower it was than usual, or than the last try. Most solves have nothing else to say about them. */
function Difference() {
  const difference = useApp().solving.difference.value;
  if (difference === null) return null;
  const { ms, than } = difference;
  const amount = (Math.abs(ms) / 1_000).toFixed(1);
  const faster = ms < 0;
  return (
    <p class="number second centre" aria-label={`${amount} seconds ${faster ? 'faster' : 'slower'} than ${than === 'usual' ? than : 'the last try'}`}>
      {faster ? '−' : '+'}{amount}{than === 'last try' && <span class="body"> on your last try</span>}
    </p>
  );
}

/** Every turn of the scramble, with those already done faded. */
function WholeScramble() {
  const { turns, done } = useApp().solving.scramble.value;
  const held = useHeld();
  return (
    <p class="solve-scramble number">
      {turns.map((turn, i) => (
        <span key={i} data-turn={i < done ? 'done' : i === done ? 'next' : undefined} data-prime={isPrime(turn) || undefined}>{turnText(held(turn))}</span>
      ))}
    </p>
  );
}

/** The one sentence a screen may have: what's wrong first, then the one thing to say about the solve. */
function Line({ onReview }: { onReview: () => void }) {
  const { link, solving, library, open } = useApp();
  const offer = useOffer();
  const status = link.status.value;
  const screen = solving.screen.value;
  const takeaway = solving.takeaway.value;
  const trouble = library.unsaved.value ? { text: 'Your last solve isn’t saved yet.', again: () => library.saveUnsaved() }
    : library.problem.value ? { text: library.problem.value, again: open } : null;
  if (trouble) {
    return (
      <div class="solve-line" role="alert">
        <button type="button" class="body centre" onClick={() => void trouble.again()}>{trouble.text} <span class="strong">Try again</span></button>
      </div>
    );
  }
  if (link.asking.value) return null;
  // Late, because usually it's over before anyone could read it.
  if (status === 'connecting') return <p class="solve-line solve-late body second centre">Turn a side to wake it</p>;
  if (status !== 'on') return <p class="solve-line body second centre" role="status">{link.problem.value}</p>;
  if (screen === 'preparing') {
    return <p class={`solve-line body second centre${solving.problem.value ? '' : ' solve-late'}`} role="status">{solving.problem.value || 'Making a scramble'}</p>;
  }
  if (screen === 'own') return <p class="solve-line body second centre" role="status">{solving.own.value === 'scramble' ? 'Your own scramble' : ''}</p>;
  if (screen === 'finished' && offer) return offer;
  if (screen !== 'finished' || !takeaway) return null;
  return <button type="button" class="solve-line solve-takeaway body centre" onClick={onReview}>{takeaway.text}</button>;
}

/** After the first solve in which they tapped for help: that saying it is enough. Once, and never again. */
function useOffer(): ComponentChildren {
  const { solving, stuck, settings, cues } = useApp();
  const listening = useListening();
  const [offered, setOffered] = useState(false);
  const told = settings.of('toldWords', false);
  const isTime = solving.screen.value === 'finished' && stuck.asked.value && cues.canListen && settings.cues.value.voice && !listening.on;
  useLayoutEffect(() => {
    if (!isTime || told.peek()) return;
    told.value = true;
    setOffered(true);
  }, [isTime]);
  if (!offered || !isTime) return null;
  if (listening.problem) return <p class="solve-line body second centre" role="status">{listening.problem}</p>;
  return (
    <button type="button" class="solve-line solve-takeaway body centre" onClick={() => void listening.set(true)}>
      <span>You can also just say “help” or “hint”. <span class="strong">Turn on</span></span>
    </button>
  );
}
