import './Review.css';
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { BorrowedPicture } from '../app/picture';
import type { PageProps } from '../app/router';
import { useApp, useRouter } from '../app/context';
import { usePicture } from '../app/hooks';
import { stepsOf } from '../app/steps';
import { Page } from '../app/Pages';
import { SOLVING_HOLD } from '../cube/hold';
import { drawnAs } from '../cube/orientation';
import type { Review } from '../review';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, GROUP_NAMES, IconButton, NumberDisplay, StepBar, type SolveSteps, type StepGroup, groupOf, inGroup, onFrame,
  stepAt, stepName, stepStart, turnText,
} from '../ui';
import { resultText, when, whenExactly } from './numbers';
import { SolveSheet } from './SolveSheet';

/** The steps an address asks for: `3` is one, `f2l` is all four pairs. */
const chosenBy = (steps: SolveSteps, asked: string): number[] =>
  (asked in GROUP_NAMES ? inGroup(steps.steps, asked as StepGroup) : [Number(asked)]);

/** One solve again, on the cube. It opens on what's worth looking at. */
export function ReviewPage({ params }: PageProps) {
  const { library, reviews, progress } = useApp();
  const router = useRouter();
  const [id, asked] = params.solve.split(':');
  const solve = library.find(id);
  /** Undefined until it's known. */
  const [review, setReview] = useState<Review | null>();
  /** The steps being looked at. Null is the whole solve. */
  const [chosen, setChosen] = useState<readonly number[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const position = useMemo(() => signal(0), []);

  useEffect(() => { if (solve) void reviews.of(solve).then(setReview); }, [solve?.id]);
  const steps = useMemo(() => (review ? stepsOf(review, progress.pace.peek()) : null), [review]);

  const look = (next: readonly number[] | null) => {
    setPlaying(false);
    setChosen(next);
    position.value = next ? stepStart(steps!, next[0]) : 0;
  };
  useEffect(() => {
    if (steps) look(asked ? chosenBy(steps, asked) : review!.takeaway ? [review!.takeaway.step] : null);
  }, [steps]);

  // From where it is to the end of what's being looked at, as fast as it was.
  const last = chosen ? chosen[chosen.length - 1] : -1;
  const end = steps && chosen && steps.steps[last].time !== null ? stepStart(steps, last + 1) : solve?.time ?? 0;
  useEffect(() => {
    if (!playing) return;
    if (position.peek() >= end) position.value = chosen ? stepStart(steps!, chosen[0]) : 0;
    return onFrame((seconds) => {
      position.value = Math.min(end, position.peek() + seconds * 1_000);
      if (position.peek() === end) setPlaying(false);
    });
  }, [playing]);

  usePicture((picture) => (review ? position.subscribe(replay(review, picture)) : undefined), [review]);

  if (!solve) return <Page back>{null}</Page>;
  const step = chosen && steps && steps.steps[chosen[0]];
  const time = step ? formatTime(chosen.reduce((sum, i) => sum + (steps.steps[i].time ?? 0), 0)).slice(0, -1) : resultText(solve);
  const name = !step ? when(solve.at) : chosen.length > 1 ? GROUP_NAMES[groupOf(step.kind)] : stepName(steps.steps, chosen[0]);
  const takeaway = review?.takeaway;
  return (
    <Page back corner={<IconButton icon="more" label="Change or delete" onPress={() => setEditing(true)} />}
      action={steps && <Button onPress={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</Button>}>
      <CubeStage label="The solve" bar={steps && <StepBar data={steps} fit="own" detail selected={chosen} position={position}
        onStep={(i) => look(chosen?.length === 1 && chosen[0] === i ? null : [i])}
        onScrub={(ms) => { setPlaying(false); setChosen([stepAt(steps, ms)]); position.value = ms; }} />} />
      <div class="review">
        <NumberDisplay size="result" read={() => time} note={!step && solve.penalty === '+2' && '+2'} />
        <p class="body review-name" data-step={step ? step.kind : undefined}>{name}</p>
        {takeaway && (!chosen || chosen.includes(takeaway.step)) && <p class="body review-line">{takeaway.text}</p>}
        {review === null && <p class="body second review-line">Some of its turns are missing, so it can’t be played.</p>}
      </div>
      <SolveSheet solve={solve} open={editing} onClose={() => setEditing(false)} onDeleted={() => router.back()}>
        <p class="body second centre">{whenExactly(solve.at)}</p>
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

/** Shows the solve as it was at any moment. The next turn is made, anything further away is just shown. */
function replay({ states, turns, times }: Review, picture: BorrowedPicture): (ms: number) => void {
  let shown = -1;
  picture.hold(drawnAs(SOLVING_HOLD));
  return (ms) => {
    let done = 0;
    // The first turn is at 0, where the solve still waits for it.
    while (done < turns.length && times[done] <= ms && ms > 0) done++;
    if (done === shown) return;
    if (done === shown + 1 && shown >= 0) picture.turn(turns[shown]);
    else picture.show(states[done]);
    shown = done;
  };
}
