import './Review.css';
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { BorrowedPicture } from '../app/picture';
import type { PageProps } from '../app/router';
import { useApp, useRouter } from '../app/context';
import { useActive, usePicture } from '../app/hooks';
import { momentAt, partsOf, placeAt, stepsOf } from '../app/steps';
import { Page } from '../app/Pages';
import type { Face } from '../cube/state';
import { type Replay, frameAt, makeReplay } from '../review';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, GROUP_NAMES, IconButton, NumberDisplay, StepBar, type SolveSteps, type StepGroup, groupOf, inGroup, onFrame,
  reducedMotion, stepAt, stepName, turnText,
} from '../ui';
import { resultText, when, whenExactly } from './numbers';
import { useReviewed } from './reviewed';
import { SolveSheet } from './SolveSheet';

/** The steps an address asks for: `3` is one, `f2l` is all four pairs. */
const chosenBy = (steps: SolveSteps, asked: string): number[] =>
  (asked in GROUP_NAMES ? inGroup(steps.steps, asked as StepGroup) : [Number(asked)]);

/** One solve again, on the cube, step by step. It opens on the moment that's worth looking at. */
export function ReviewPage({ params }: PageProps) {
  const { progress, solving, cues } = useApp();
  const router = useRouter();
  const active = useActive().value;
  const [id, asked] = params.solve.split(':');
  const { solve, review, lessons } = useReviewed(id);
  /** The steps being looked at. Null is the whole solve. */
  const [chosen, setChosen] = useState<readonly number[] | null>(null);
  const [playing, setPlaying] = useState(false);
  /** The better way has been shown, so it's on to the next step. */
  const [seen, setSeen] = useState(false);
  const [editing, setEditing] = useState(false);
  /** Milliseconds after the first turn. */
  const moment = useMemo(() => signal(0), []);
  /** The same along the bar, which has every go at a pair in one place. */
  const position = useMemo(() => signal(0), []);
  const film = useMemo(() => (review?.steps.length ? { steps: stepsOf(review, progress.pace.peek()), parts: partsOf(review), replay: makeReplay(review) } : null), [review]);
  const steps = film?.steps;

  const move = (to: number, place = placeAt(film!.parts, to)) => {
    moment.value = to;
    position.value = place;
  };
  const partsIn = (which: readonly number[] | null) =>
    film!.parts.filter(({ step }) => !which || which.includes(step)).toSorted((a, b) => a.start - b.start);
  /** A moment earlier for the first turn, so that it can be seen. */
  const startOf = ({ start }: { start: number }) => start || film!.replay.start;
  const look = (which: readonly number[] | null, at = startOf(partsIn(which)[0] ?? review!.steps[which![0]])) => {
    setChosen(which);
    setSeen(false);
    move(at);
    setPlaying(which !== null && !reducedMotion());
  };
  useEffect(() => {
    if (!steps) return;
    const { takeaway } = review!;
    if (asked) look(chosenBy(steps, asked));
    else if (takeaway) look([takeaway.step], takeaway.at);
    else look(null);
  }, [steps]);

  // As fast as it was: the waiting is what there is to learn from.
  useEffect(() => {
    if (!playing || !active) return;
    const parts = partsIn(chosen);
    const partAt = (at: number) => parts.find(({ end }) => at < end);
    if (parts.length && !partAt(moment.peek())) move(startOf(parts[0]));
    return onFrame((seconds) => {
      const part = partAt(moment.peek());
      if (!part) return setPlaying(false);
      const to = Math.min(part.end, Math.max(startOf(part), moment.peek() + seconds * 1_000));
      move(to, part.place + Math.max(0, to - part.start));
    });
  }, [playing, active, chosen]);

  usePicture((picture) => (film ? moment.subscribe(play(film.replay, picture)) : undefined), [film]);

  if (!solve) return <Page back>{null}</Page>;
  const [first] = chosen ?? [];
  const step = chosen && steps && steps.steps[first];
  const time = step ? formatTime(chosen.reduce((sum, i) => sum + (steps.steps[i].time ?? 0), 0)).slice(0, -1) : resultText(solve);
  const name = !step ? when(solve.at) : chosen.length > 1 ? GROUP_NAMES[groupOf(step.kind)] : stepName(steps.steps, first);
  const takeaway = review?.takeaway;
  const lesson = chosen?.length === 1 ? lessons?.[first] : undefined;
  const text = takeaway && chosen?.includes(takeaway.step) ? takeaway.text : lesson?.text;
  /** After one step comes the next. The whole solve, or all four pairs, is gone through from its first. */
  const next = chosen?.length === 1 ? first + 1 : first ?? 0;

  return (
    <Page back corner={<IconButton icon="more" label="More about this solve" onPress={() => setEditing(true)} />} action={steps && lessons && (
      <>
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={() => setPlaying(!playing)} />
        {lesson?.better && !seen
          ? <Button onPress={() => { setPlaying(false); setSeen(true); router.go(`better/${id}:${first}`); }}>Show a better way</Button>
          : next < review!.steps.length ? <Button onPress={() => look([next])}>{next > first ? 'Next step' : 'Step by step'}</Button>
            : <Button onPress={() => router.back()}>Done</Button>}
      </>
    )}>
      <CubeStage label="The solve" onPress={steps ? () => setPlaying(!playing) : undefined}
        bar={steps && <StepBar data={steps} fit="own" detail selected={chosen} position={position}
          onStep={(i) => look(chosen?.length === 1 && first === i ? null : [i])}
          onScrub={(ms) => {
            const at = stepAt(steps, ms);
            setPlaying(false);
            if (chosen?.length !== 1 || at !== first) {
              if (chosen) cues.cue('tap');
              setChosen([at]);
              setSeen(false);
            }
            move(momentAt(film!.parts, ms), ms);
          }} />} />
      <div class="review">
        <NumberDisplay size="result" read={() => time} note={!step && solve.penalty === '+2' && '+2'} />
        <p class="body review-name" data-step={step ? step.kind : undefined}>{name}</p>
        {text && <p key={text} class="body review-line">{text}</p>}
        {(review === null || review?.steps.length === 0) && <p class="body second review-line">Some of its turns are missing, so it can’t be played.</p>}
      </div>
      <SolveSheet solve={solve} open={editing} onClose={() => setEditing(false)} onDeleted={() => router.back()}>
        <p class="body second centre">{whenExactly(solve.at)}</p>
        <Facts facts={[
          { name: 'Turns', value: String(solve.turns) },
          { name: 'Turns a second', value: ((solve.turns * 1_000) / Math.max(1, solve.time)).toFixed(1) },
          { name: 'Before the start', value: formatTime(solve.thinking) },
        ]} />
        {solve.scramble && (
          <>
            <p class="body second centre" style={{ textWrap: 'balance' }}>{turnText(solve.scramble)}</p>
            <Button onPress={() => { solving.again(solve); router.tab('solve'); }}>Solve it again</Button>
          </>
        )}
      </SolveSheet>
    </Page>
  );
}

/** Shows the solve as it was at any moment, held as it was, with a layer part of the way if it was turning. */
function play(replay: Replay, picture: BorrowedPicture): (moment: number) => void {
  let shown = '';
  let moving: Face[] = [];
  return (moment) => {
    const { state, turning, orientation } = frameAt(replay, moment);
    const faces = turning.map(({ turn }) => turn.face);
    if (state !== shown || moving.some((face) => !faces.includes(face))) picture.show(state);
    for (const { turn, progress } of turning) picture.setTurn(turn.face, turn.quarters === 3 ? -progress : progress);
    picture.hold(orientation);
    shown = state;
    moving = faces;
  };
}
