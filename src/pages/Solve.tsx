import './Solve.css';
import { useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { useCube, useImmersive } from '../app/hooks';
import { Page } from '../app/Pages';
import { INSPECTION_MS } from '../solve/flow';
import { average, formatTime, result } from '../solve/stats';
import { Button, CubeStage, NumberDisplay, StepBar, StepRing, StepTimes, TurnStrip } from '../ui';
import { CubeSign } from './CubeSign';
import { SolveSheet } from './SolveSheet';

const tenths = (ms: number) => formatTime(ms).slice(0, -1);

/** Everything about solving on one page that changes with what the cube does. */
export function SolvePage() {
  const { link, solving, library, settings } = useApp();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  useCube(solving);
  const screen = solving.screen.value;
  useImmersive(screen === 'solving');

  const steps = solving.steps;
  const ring = settings.steps.value === 'ring';
  const finished = solving.finished.value;
  const inspecting = screen === 'ready' && settings.inspection.value;
  const connected = link.status.value === 'on';
  const problem = link.problem.value || solving.problem.value;
  const review = (step?: number) => router.go(`review/${finished!.id}${step === undefined ? '' : `:${step}`}`);
  const open = screen === 'finished' ? review : undefined;

  const countdown = () => {
    const left = solving.inspectionLeft() ?? INSPECTION_MS;
    return left > 0 ? String(Math.ceil(left / 1_000)) : left > -2_000 ? '+2' : 'DNF';
  };

  return (
    <Page tabs corner={screen !== 'solving' && <CubeSign />} action={
      screen === 'finished' ? <Button onPress={() => review()}>Review</Button>
        : !connected && link.status.value !== 'unsupported' && (
          <Button busy={link.status.value === 'connecting'} onPress={() => void link.connect()}>Connect cube</Button>
        )
    }>
      <CubeStage label="Your cube" ring={ring && <StepRing data={steps} onStep={open} />} bar={!ring && <StepBar data={steps} onStep={open} />} />
      <div class="solve">
        {screen === 'finished' && finished ? (
          <>
            <NumberDisplay read={() => (finished.penalty === 'DNF' ? 'DNF' : formatTime(result(finished)))} note={finished.penalty === '+2' && '+2'}
              label="Change or delete this solve" onPress={() => setEditing(true)} />
            <StepTimes data={steps} onStep={open} />
            <Averages />
          </>
        ) : !connected ? <p class="body second centre">{problem}</p>
          : screen === 'scrambling' ? <TurnStrip turns={solving.turns.value} />
            : screen === 'solving' ? <NumberDisplay running read={() => tenths(solving.elapsed())} />
              : screen === 'ready' ? <NumberDisplay running={inspecting} read={inspecting ? countdown : () => '0.0'} />
                : <p class="body second centre">{solving.problem.value}</p>}
      </div>
      {library.unsaved.value.length > 0 && screen !== 'solving' && (
        <Button kind="quiet" danger onPress={() => void library.saveUnsaved()}>Not saved. Try again</Button>
      )}
      {finished && <SolveSheet solve={finished} open={editing} onClose={() => setEditing(false)} />}
    </Page>
  );
}

/** Averages of 5 and 12, once there are any. */
function Averages() {
  const solves = useApp().library.current.value;
  const five = average(solves, 5);
  const twelve = average(solves, 12);
  if (five === null) return null;
  return (
    <p class="body second averages">
      <span aria-label={`Average of 5: ${formatTime(five)}`}>{formatTime(five)}</span>
      {twelve !== null && <span aria-label={`Average of 12: ${formatTime(twelve)}`}>{formatTime(twelve)}</span>}
    </p>
  );
}
