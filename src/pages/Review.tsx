import './Review.css';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PageProps } from '../app/router';
import { useApp, useRouter } from '../app/context';
import { useActive, usePicture } from '../app/hooks';
import { stepsOf } from '../app/steps';
import { Page } from '../app/Pages';
import { hasDate } from '../progress';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, GROUP_NAMES, IconButton, NumberDisplay, StepBar, type SolveSteps, type StepGroup, groupOf, inGroup,
  reducedMotion, stepAt, stepName, turnText,
} from '../ui';
import { resultText, tenths, when, whenExactly } from './numbers';
import { Film } from './review/film';
import { useReviewed } from './review/reviewed';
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
  /** The better way has been shown, so it's on to the next step. */
  const [seen, setSeen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [steps, film] = useMemo(() => (review?.steps.length ? [stepsOf(review, progress.pace.peek()), new Film(review)] : [null, null]), [review]);
  usePicture((picture) => film?.on(picture), [film]);
  useEffect(() => (active ? undefined : film?.pause()), [film, active]);

  /** Shows these steps from the start or another moment, or the whole solve. */
  const look = (which: readonly number[] | null, from?: number) => {
    setChosen(which);
    setSeen(false);
    film!.choose(which);
    film!.go(from);
    if (which && !reducedMotion()) film!.play();
  };
  useEffect(() => {
    if (!steps) return;
    const { takeaway } = review!;
    if (asked) look(chosenBy(steps, asked));
    else if (takeaway) look([takeaway.step], takeaway.at);
    else look(null);
    return () => film.pause();
  }, [film]);

  if (!solve) return <Page back>{null}</Page>;
  const [first] = chosen ?? [];
  const step = chosen && steps && steps.steps[first];
  const time = step ? tenths(chosen.reduce((sum, i) => sum + (steps.steps[i].time ?? 0), 0)) : resultText(solve);
  const name = !step ? hasDate(solve) && when(solve.at) : chosen.length > 1 ? GROUP_NAMES[groupOf(step.kind)] : stepName(steps.steps, first);
  const takeaway = review?.takeaway;
  const lesson = chosen?.length === 1 ? lessons?.[first] : undefined;
  const text = takeaway && chosen?.includes(takeaway.step) ? takeaway.text : lesson?.text;
  /** After one step comes the next. The whole solve, or all four pairs, is gone through from its first. */
  const next = chosen?.length === 1 ? first + 1 : first ?? 0;

  const playing = film?.playing.value;
  const playOrPause = () => (playing ? film!.pause() : film!.play());

  return (
    <Page back corner={<IconButton icon="more" label="More about this solve" onPress={() => setEditing(true)} />} action={steps && lessons && (
      <>
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={playOrPause} />
        {lesson?.better && !seen
          ? <Button onPress={() => { setSeen(true); router.go(`better/${id}:${first}`); }}>Show a better way</Button>
          : next < review!.steps.length ? <Button onPress={() => look([next])}>{next > first ? 'Next step' : 'Step by step'}</Button>
            : <Button onPress={() => router.back()}>Done</Button>}
      </>
    )}>
      <CubeStage label="The solve" onPress={steps ? playOrPause : undefined}
        bar={steps && <StepBar data={steps} fit="own" detail selected={chosen} position={film.position}
          onStep={(i) => look(chosen?.length === 1 && first === i ? null : [i])}
          onScrub={(ms, when) => {
            const at = stepAt(steps, ms);
            if (chosen?.length !== 1 || at !== first) {
              cues.cue('tap');
              setChosen([at]);
              setSeen(false);
              film.choose([at]);
            }
            film.scrub(ms);
            if (when === 'end') film.letGo();
          }} />} />
      <div class="review">
        <NumberDisplay size="result" read={() => time} note={!step && solve.penalty === '+2' && '+2'} />
        {name && <p class="body review-name" data-step={step ? step.kind : undefined}>{name}</p>}
        {text && <p key={text} class="body review-line">{text}</p>}
        {solve.turns > 0 && (review === null || review?.steps.length === 0) && <p class="body second review-line">Some of its turns are missing, so it can’t be played.</p>}
      </div>
      <SolveSheet solve={solve} open={editing} onClose={() => setEditing(false)} onDeleted={() => router.back()}>
        {hasDate(solve) && <p class="body second centre">{whenExactly(solve.at)}</p>}
        {solve.turns > 0 && (
          <Facts facts={[
            { name: 'Turns', value: String(solve.turns) },
            { name: 'Turns a second', value: ((solve.turns * 1_000) / Math.max(1, solve.time)).toFixed(1) },
            { name: 'Before the start', value: formatTime(solve.thinking) },
          ]} />
        )}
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
