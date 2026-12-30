import './Solve.css';
import { effect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useActive, useCube, useHeld, useImmersive } from '../app/hooks';
import { Page } from '../app/Pages';
import { parseTurn } from '../cube/state';
import { INSPECTION_MS } from '../solve/flow';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, NumberDisplay, Sheet, StepBar, StepRing, StepTimes, type StepGroup, TurnStrip, nextSpoken, turnText,
} from '../ui';
import { CubeSign } from './CubeSign';
import { averages, resultSpoken, resultText } from './numbers';
import { SolveSheet } from './SolveSheet';

/** Hundredths can't be read while they run. */
const tenths = (ms: number) => formatTime(ms).slice(0, -1);
/** How long the way to give up stays, once asked for. */
const STOP_MS = 4_000;
/** The solved cube is only a solved cube for this long. Then it shows how the next scramble begins. */
const NEXT_AFTER_MS = 3_000;

/** One page for everything around a solve. What's on it follows what the cube does. */
export function SolvePage() {
  const { link, solving, library, settings } = useApp();
  const router = useRouter();
  const held = useHeld();
  const [sheet, setSheet] = useState<'solve' | 'scramble' | null>(null);
  const [stopping, setStopping] = useState(false);
  useCube(solving);
  useNextTurnOnCube();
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
  const ring = settings.steps.value === 'ring';
  const timed = done || screen === 'ready' || screen === 'solving';
  const turns = solving.turns.value.map((turn) => ({ ...turn, text: held(turn.text) }));
  const review = (step?: number | StepGroup) => router.go(`review/${finished!.id}${step === undefined ? '' : `:${step}`}`);
  const open = done ? review : undefined;

  let action: ComponentChildren = null;
  if (screen === 'solving') action = stopping && <Button kind="quiet" onPress={() => solving.stop()}>Stop</Button>;
  else if (status === 'on') action = done && <Button onPress={() => review()}>Review</Button>;
  else if (status !== 'unsupported') {
    action = <Button busy={status === 'connecting'} onPress={() => void link.connect()}>{status === 'connecting' ? 'Connecting' : 'Connect cube'}</Button>;
  }

  return (
    <Page tabs corner={screen !== 'solving' && <CubeSign />} action={action}>
      <CubeStage label="Your cube" ring={ring && <StepRing data={steps} onStep={open} hidden={!timed} />}
        bar={!ring && <StepBar data={steps} onStep={open} hidden={!timed} />} />
      <div class="solve">
        {timed && (
          <NumberDisplay key="time" running={!done} note={done && done.penalty === '+2' && '+2'}
            read={() => (done ? resultText(done) : screen === 'solving' ? tenths(solving.elapsed()) : countdown(solving.inspectionLeft(), settings.inspection.peek()))}
            label={done ? `${resultSpoken(done)}. Change or delete` : screen === 'solving' ? 'Solving. Press for a way to stop' : undefined}
            onPress={done ? () => setSheet('solve') : screen === 'solving' ? () => setStopping(true) : undefined} />
        )}
        {done && (
          <div class="solve-after">
            <Difference />
            <StepTimes data={steps} compare={solving.learned.value} onStep={open} />
          </div>
        )}
        {screen === 'scrambling' && (
          <>
            {status === 'on' && !link.hold.value && <p class="body centre solve-hold">White up, green facing you</p>}
            <TurnStrip turns={turns} onPress={() => setSheet('scramble')} />
          </>
        )}
        {(done || !timed) && <Line onStep={review} />}
      </div>
      <p class="sr" role="status">
        {screen === 'scrambling' ? nextSpoken(turns) : screen === 'ready' ? 'Ready' : done ? `${resultSpoken(done)}. ${turns.length ? nextSpoken(turns) : ''}` : ''}
      </p>
      {latest.current && (
        <SolveSheet solve={latest.current} open={sheet === 'solve'} onClose={() => setSheet(null)}>
          <Facts facts={averages(library.current.value, [5, 12])} />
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

/** How much faster or slower than usual it was. Most solves have nothing else to say about them. */
function Difference() {
  const difference = useApp().solving.difference.value;
  if (difference === null) return null;
  const amount = (Math.abs(difference) / 1_000).toFixed(1);
  const faster = difference < 0;
  return <p class="number second centre" aria-label={`${amount} seconds ${faster ? 'faster' : 'slower'} than usual`}>{faster ? '−' : '+'}{amount}</p>;
}

/** Every turn of the scramble, with those already done faded. */
function WholeScramble() {
  const { turns, done } = useApp().solving.scramble.value;
  const held = useHeld();
  return (
    <p class="solve-scramble number">
      {turns.map((turn, i) => <span key={i} data-turn={i < done ? 'done' : i === done ? 'next' : undefined}>{turnText(held(turn))}</span>)}
    </p>
  );
}

/** The one sentence a screen may have: what's wrong first, then the one thing to say about the solve. */
function Line({ onStep }: { onStep: (step: number) => void }) {
  const { link, solving, library, open } = useApp();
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
  if (screen !== 'finished' || !takeaway) return null;
  return <button type="button" class="solve-line solve-takeaway body centre" onClick={() => onStep(takeaway.step)}>{takeaway.text}</button>;
}

/** Shows the scramble's next turn on the cube itself. */
function useNextTurnOnCube(): void {
  const { solving, picture } = useApp();
  const active = useActive().value;
  useEffect(() => {
    if (!active) return;
    const stop = effect(() => {
      const [next] = solving.turns.value;
      const later = solving.screen.value === 'finished';
      const show = () => picture.live.next(next ? parseTurn(next.text) : null, next?.wrong);
      if (!later) return show();
      picture.live.next(null);
      const timer = setTimeout(show, NEXT_AFTER_MS);
      return () => clearTimeout(timer);
    });
    return () => { stop(); picture.live.next(null); };
  }, [active, solving, picture]);
}
