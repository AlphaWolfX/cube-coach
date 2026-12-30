import './Solve.css';
import { effect } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useActive, useCube, useImmersive } from '../app/hooks';
import { Page } from '../app/Pages';
import { parseTurn } from '../cube/state';
import { INSPECTION_MS } from '../solve/flow';
import { formatTime, result } from '../solve/stats';
import { Button, CubeStage, Facts, NumberDisplay, Sheet, StepBar, StepRing, StepTimes, TurnStrip, turnText } from '../ui';
import { CubeSign } from './CubeSign';
import { averages } from './numbers';
import { SolveSheet } from './SolveSheet';

/** Hundredths can't be read while they run. */
const tenths = (ms: number) => formatTime(ms).slice(0, -1);
/** How long the way to give up stays, once asked for. */
const STOP_MS = 4_000;

/** One page for everything around a solve. What's on it follows what the cube does. */
export function SolvePage() {
  const { link, solving, library, settings, simulator } = useApp();
  const router = useRouter();
  const [sheet, setSheet] = useState<'solve' | 'scramble' | null>(null);
  const [stopping, setStopping] = useState(false);
  useCube(solving);
  useNextTurnOnCube();
  const { steps } = solving;
  const screen = solving.screen.value;
  useImmersive(screen === 'solving');

  useEffect(() => {
    if (!stopping) return;
    const timer = setTimeout(() => setStopping(false), STOP_MS);
    return () => { clearTimeout(timer); setStopping(false); };
  }, [stopping, screen]);
  useEffect(() => { if (screen !== 'scrambling') setSheet((open) => (open === 'scramble' ? null : open)); }, [screen]);

  const status = link.status.value;
  const finished = solving.finished.value;
  // A deleted solve is gone before its sheet has slid away.
  const latest = useRef(finished);
  latest.current = finished ?? latest.current;
  const ring = settings.steps.value === 'ring';
  const untimed = !['ready', 'solving', 'finished'].includes(screen);
  const review = (step?: number) => router.go(`review/${finished!.id}${step === undefined ? '' : `:${step}`}`);
  const open = screen === 'finished' ? review : undefined;

  let action: ComponentChildren = null;
  if (screen === 'solving') action = stopping && <Button kind="quiet" onPress={() => solving.stop()}>Stop</Button>;
  else if (status === 'on') action = screen === 'finished' && <Button onPress={() => review()}>Review</Button>;
  else if (status !== 'unsupported') {
    action = <Button busy={status === 'connecting'} onPress={() => void link.connect()}>{status === 'connecting' ? 'Connecting' : 'Connect cube'}</Button>;
  }

  return (
    <Page tabs corner={screen !== 'solving' && <CubeSign />} action={action}>
      <CubeStage label="Your cube" ring={ring && <StepRing data={steps} onStep={open} hidden={untimed} />}
        bar={!ring && <StepBar data={steps} onStep={open} hidden={untimed} />} />
      <div class="solve">
        {screen === 'finished' && finished ? (
          <>
            <NumberDisplay read={() => (finished.penalty === 'DNF' ? 'DNF' : formatTime(result(finished)))} note={finished.penalty === '+2' && '+2'}
              label="Change or delete this solve" onPress={() => setSheet('solve')} />
            <div class="solve-after"><StepTimes data={steps} onStep={open} /></div>
          </>
        ) : screen === 'solving' ? (
          <NumberDisplay running read={() => tenths(solving.elapsed())} label="Solving" onPress={() => setStopping(true)} />
        ) : screen === 'ready' ? <Ready />
          : screen === 'scrambling' && (
            <>
              {!settings.of('held', !!simulator).value && <p class="body centre solve-hold">White up, green facing you</p>}
              <TurnStrip turns={solving.turns.value} onPress={() => setSheet('scramble')} />
            </>
          )}
        {screen !== 'solving' && screen !== 'ready' && <Line onStep={review} />}
      </div>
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

/** Every turn of the scramble, with those already done faded. */
function WholeScramble() {
  const { turns, done } = useApp().solving.scramble.value;
  return (
    <p class="solve-scramble number">
      {turns.map((turn, i) => <span key={i} data-turn={i < done ? 'done' : i === done ? 'next' : undefined}>{turnText(turn)}</span>)}
    </p>
  );
}

/** Zero, or the countdown before the first turn. */
function Ready() {
  const { solving, settings } = useApp();
  if (!settings.inspection.value) return <NumberDisplay read={() => '0.0'} />;
  return (
    <NumberDisplay running read={() => {
      const left = solving.inspectionLeft() ?? INSPECTION_MS;
      return left > 0 ? String(Math.ceil(left / 1_000)) : left > -2_000 ? '+2' : 'DNF';
    }} />
  );
}

/** The one sentence a screen may have: what's wrong first, then the one thing to say about the solve. */
function Line({ onStep }: { onStep: (step?: number) => void }) {
  const { link, solving, library, problem } = useApp();
  const status = link.status.value;
  const screen = solving.screen.value;
  const takeaway = solving.takeaway.value;
  if (problem.value) return <p class="solve-line body centre" role="alert">{problem.value}</p>;
  if (library.unsaved.value.length) {
    return (
      <div class="solve-line" role="alert">
        <button type="button" class="body centre" onClick={() => void library.saveUnsaved()}>
          Your last solve isn’t saved yet. <span class="strong">Try again</span>
        </button>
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
  const { text, step } = takeaway;
  return step === null ? <p class="solve-line solve-takeaway body centre">{text}</p>
    : <button type="button" class="solve-line solve-takeaway body centre" onClick={() => onStep(step)}>{text}</button>;
}

/** Shows the scramble's next turn on the cube itself. */
function useNextTurnOnCube(): void {
  const { solving, picture } = useApp();
  const active = useActive().value;
  useEffect(() => {
    if (!active) return;
    const stop = effect(() => {
      const [next] = solving.screen.value === 'scrambling' ? solving.turns.value : [];
      picture.live.next(next ? parseTurn(next.text) : null, next?.wrong);
    });
    return () => { stop(); picture.live.next(null); };
  }, [active, solving, picture]);
}
