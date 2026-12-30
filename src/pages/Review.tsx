import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PageProps } from '../app/router';
import { useApp, useRouter } from '../app/context';
import { usePicture } from '../app/hooks';
import { Page } from '../app/Pages';
import { stepsOf } from '../app/solving';
import { applyTurn, parseTurn } from '../cube/state';
import type { Recording } from '../solve/solve';
import { formatResult, formatTime } from '../solve/stats';
import { type BorrowedPicture } from '../app/picture';
import { CubeStage, Facts, IconButton, NumberDisplay, StepBar, StepTimes, stepName, stepStart, turnText } from '../ui';
import { SolveSheet } from './SolveSheet';

/** A stand-in for the real review: the solve on the cube, moved with the bar. */
export function ReviewPage({ params }: PageProps) {
  const { library, solving } = useApp();
  const router = useRouter();
  const [id, first] = params.solve.split(':');
  const solve = library.find(id);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [step, setStep] = useState<number | null>(first ? Number(first) : null);
  const [editing, setEditing] = useState(false);
  const position = useMemo(() => signal(0), []);

  useEffect(() => { void library.recording(id).then(setRecording); }, [id]);
  const steps = useMemo(() => solve && recording && stepsOf(solve, recording, solving.usual.peek()), [solve, recording]);
  const states = useMemo(() => {
    if (!recording) return [];
    let state = recording.start;
    return [{ at: -1, state }, ...recording.turns.split(' ').filter(Boolean).map((turn, i) =>
      ({ at: recording.times[i], state: state = applyTurn(state, parseTurn(turn)) }))];
  }, [recording]);

  usePicture((picture: BorrowedPicture) => {
    let shown = '';
    return position.subscribe((ms) => {
      const now = states.findLast(({ at }) => at <= ms)?.state;
      if (now && now !== shown) picture.show(shown = now);
    });
  }, [states]);
  useEffect(() => { if (steps && step !== null) position.value = stepStart(steps, step); }, [steps, step]);

  if (!solve) return <Page back>{null}</Page>;
  return (
    <Page back corner={<IconButton icon="more" label="Change or delete" onPress={() => setEditing(true)} />}>
      <CubeStage label="The solve" bar={steps && <StepBar data={steps} fit="own" detail selected={step} position={position} onStep={setStep}
        onScrub={(ms) => { setStep(null); position.value = ms; }} />} />
      <div class="stack centre">
        <NumberDisplay size="result" read={() => (steps && step !== null
          ? `${stepName(steps.steps, step)} ${((steps.steps[step].time ?? 0) / 1_000).toFixed(1)}` : formatResult(solve))} />
        {steps && <StepTimes data={steps} onStep={setStep} />}
      </div>
      <SolveSheet solve={solve} open={editing} onClose={() => setEditing(false)} onDeleted={() => router.back()}>
        <Facts facts={[
          { name: 'Turns', value: String(solve.turns) },
          { name: 'Turns a second', value: ((solve.turns * 1_000) / Math.max(1, solve.time)).toFixed(1) },
          { name: 'Before the start', value: formatTime(solve.thinking) },
        ]} />
        {solve.scramble && <p class="body second centre" style={{ textWrap: 'balance' }}>{turnText(solve.scramble)}</p>}
      </SolveSheet>
    </Page>
  );
}
