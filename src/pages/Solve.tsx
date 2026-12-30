import './Solve.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useCube, useHeld, useHighlight, useImmersive, useListening, useNextTurn } from '../app/hooks';
import { Page } from '../app/Pages';
import { INSPECTION_MS } from '../solve/flow';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, NumberDisplay, PatternRow, Patterns, RingTimes, Sheet, StepRing, type StepGroup, TurnStrip, isPrime, nextSpoken, turnText,
} from '../ui';
import { CubeSign } from './CubeSign';
import { resultSpoken, resultText, tenths } from './numbers';
import { useReviewed } from './review/reviewed';
import { ConnectButton } from './coach/parts';
import { SolveSheet } from './SolveSheet';

/** How long the way to give up stays, once asked for. */
const STOP_MS = 4_000;
/** The solved cube is only a solved cube for this long. Then it shows how the next scramble begins. */
const NEXT_AFTER_MS = 3_000;
/** The second half of a double turn usually follows at once, so the arrow for it can wait. */
const HALF_MS = 500;

/** One page for everything around a solve. What's on it follows what the cube does. */
export function SolvePage() {
  const { link, solving, stuck, library, settings, progress } = useApp();
  const router = useRouter();
  const held = useHeld();
  const [sheet, setSheet] = useState<'solve' | 'scramble' | null>(null);
  const [stopping, setStopping] = useState(false);
  // Ready by the time anyone asks for the review.
  useReviewed(solving.finished.value?.id);
  useCube(solving);
  useHighlight(stuck.lit.value);
  useNextTurn(() => {
    if (stuck.next.value) return { turn: stuck.next.value, wait: stuck.next.value.whole ? HALF_MS : 0 };
    const [turn] = solving.turns.value;
    return { turn, wait: solving.screen.value === 'finished' ? NEXT_AFTER_MS : turn?.whole ? HALF_MS : 0 };
  });
  const { steps } = solving;
  const screen = solving.screen.value;
  useImmersive(screen === 'solving');

  useEffect(() => {
    if (!stopping) return;
    const timer = setInterval(() => {
      // Whoever got to it without touching the screen may need longer.
      if (!document.activeElement?.closest('.page-action')) setStopping(false);
    }, STOP_MS);
    return () => { clearInterval(timer); setStopping(false); };
  }, [stopping, screen]);
  // A sheet belongs to the screen it was opened on.
  useEffect(() => setSheet(null), [screen]);

  const status = link.status.value;
  const finished = solving.finished.value;
  // A deleted solve is gone before its sheet has slid away.
  const latest = useRef(finished);
  latest.current = finished ?? latest.current;
  const done = screen === 'finished' && finished;
  const timed = done || screen === 'ready' || screen === 'solving';
  const turns = solving.turns.value.map((turn) => ({ ...turn, text: held(turn.text), ...(turn.whole && { whole: held(turn.whole) }) }));
  const review = (step?: number | StepGroup) => router.go(`review/${finished!.id}${step === undefined ? '' : `:${step}`}`);
  const open = done ? review : undefined;
  const compares = progress.usual.value !== null || solving.difference.value?.than === 'last try';

  /** Quietly there from the end of the scramble on. Nothing is said or shown until they ask. */
  const canAsk = screen === 'ready' || screen === 'solving';

  let action: ComponentChildren = null;
  if (screen === 'solving' && stopping) action = <Button kind="quiet" onPress={() => solving.stop()}>Stop</Button>;
  else if (canAsk) {
    const helping = stuck.helping.value;
    action = (
      <>
        <Button kind="quiet" onPress={() => void stuck.giveHint()}>Hint</Button>
        <Button kind="quiet" onPress={() => (helping ? stuck.stopHelp() : stuck.help())}>{helping ? 'Whole alg' : 'Help'}</Button>
      </>
    );
  } else if (status === 'on') {
    action = done && (
      <>
        {done.scramble && <Button kind="beside" label="Retry the same scramble" onPress={() => solving.again(done)}>Retry</Button>}
        <Button onPress={() => review()}>Review</Button>
      </>
    );
  } else if (status !== 'unsupported') action = <ConnectButton />;

  return (
    <Page tabs corner={screen !== 'solving' && <CubeSign />} action={action}>
      <CubeStage label="Your cube" around={done ? (room) => <RingTimes data={steps} compare={compares} onStep={open} room={room} /> : null}
        ring={<StepRing data={steps} onStep={open} hidden={!timed} />} />
      <div class="solve">
        {timed && (
          <NumberDisplay key="time" running={!done} note={done && done.penalty === '+2' && '+2'}
            read={() => (done ? resultText(done) : screen === 'solving' ? tenths(solving.elapsed()) : countdown(solving.inspectionLeft(), settings.inspection.peek()))}
            label={done ? `${resultSpoken(done)}. Change or delete` : screen === 'solving' ? 'Solving. Press for a way to stop' : undefined}
            onPress={done ? () => setSheet('solve') : screen === 'solving' ? () => setStopping(true) : undefined} />
        )}
        {done && <div class="solve-after"><Difference /></div>}
        {screen === 'scrambling' && (
          <>
            {status === 'on' && !link.hold.value && <p class="body centre solve-hold">White up, green facing you</p>}
            <TurnStrip turns={turns} onPress={() => setSheet('scramble')} />
          </>
        )}
        {canAsk && stuck.name.value !== '' && <WayOut />}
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
      <Sheet open={sheet === 'scramble'} onClose={() => setSheet(null)} label="Scramble">
        <WholeScramble />
        <Button onPress={() => { setSheet(null); solving.skip(); }}>New scramble</Button>
      </Sheet>
    </Page>
  );
}

/** What stands where the time will be: zero, or the seconds of inspection that are left. */
function countdown(left: number | null, inspection: boolean): string {
  if (!inspection) return '0.0';
  const ms = left ?? INSPECTION_MS;
  return ms > 0 ? String(Math.ceil(ms / 1_000)) : '+2';
}

/** What comes next, for whoever asked: the idea, or the turns, which stay until they're done. With help, the pattern that's due stands above them. */
function WayOut() {
  const { stuck } = useApp();
  const held = useHeld();
  const [next, alg] = [stuck.next.value, stuck.alg.value];
  return (
    <>
      <p class="solve-line solve-stuck body centre" role="status" data-wrong={next?.wrong || undefined}>{next?.wrong ? `Undo with ${turnText(held(next.text))}` : stuck.name.value}</p>
      <p class="solve-line solve-hint body second centre" role="status">{next?.wrong ? '' : turnText(stuck.hint.value)}</p>
      {alg && <Alg {...alg} step={stuck.helping.value} />}
    </>
  );
}

function Alg({ patterns, done, step }: { patterns: readonly (readonly string[])[]; done: number; step: boolean }) {
  const ends = patterns.map((_, i) => patterns.slice(0, i + 1).flat().length);
  const due = ends.findIndex((end) => end > done);
  const { length } = patterns.flat();
  return (
    <div class="solve-alg">
      {step && due >= 0 && <PatternRow key={due} turns={patterns[due]} done={done - (ends[due - 1] ?? 0)} />}
      {(!step || patterns.length > 1) && <Patterns groups={patterns} size={step ? 17 : length > 16 ? 24 : 28} at={done} />}
    </div>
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
