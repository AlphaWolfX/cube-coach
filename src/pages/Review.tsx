import './Review.css';
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PageProps } from '../app/router';
import { caseIn } from '../app/coaches';
import { useApp, useRouter } from '../app/context';
import { useActive, usePicture } from '../app/hooks';
import type { Better } from '../app/lessons';
import { stepsOf } from '../app/steps';
import { Page } from '../app/Pages';
import { caseWalk, turnsIn } from '../app/walks';
import { caseOf } from '../lastlayer';
import { hasDate } from '../progress';
import { type Review, stretchesOf } from '../review';
import { formatTime } from '../solve/stats';
import { isLastLayer, kindOf } from '../training';
import {
  Button, CubeStage, Facts, GROUP_NAMES, IconButton, List, NumberDisplay, Row, SpeedSlider, StepBar, StepTabs, type SolveSteps, type StepGroup, inGroup,
  isPrime, readSpeed, reducedMotion, stepAt, turnText,
} from '../ui';
import { classes } from '../ui/reactive';
import { resultText, tenths, when, whenExactly } from './numbers';
import { Film } from './review/film';
import { useReviewed } from './review/reviewed';
import { SolveSheet } from './SolveSheet';

/** The steps an address asks for: `3` is one, `f2l` is all four pairs. */
const chosenBy = (steps: SolveSteps, asked: string): number[] =>
  (asked in GROUP_NAMES ? inGroup(steps.steps, asked as StepGroup) : [Number(asked)]);

/** Without what isn't shown, so that the two times add up to the one above them. */
const cut = (ms: number) => Math.floor(ms / 100) * 100;

/** How long nothing was turned in these steps, or in all of them: before the first turn, and wherever they stopped. */
const lookingIn = ({ steps }: Review, chosen: readonly number[] | null): number => steps.filter(({ done }, i) => done && (!chosen || chosen.includes(i)))
  .flatMap(stretchesOf).reduce((sum, { thinking, pauses }) => pauses.reduce((all, { length }) => all + length, sum + thinking), 0);

/** The algorithms a last layer needed. Each leads to its case in Train. */
function Algorithms({ better: { practice: { items }, choice }, said = '' }: { better: Better; said?: string }) {
  const taught = useApp().training.value!.taught.value;
  const router = useRouter();
  const cases = items.filter(isLastLayer);
  return cases.length > 0 && (
    <div class="review-algs">
      <List>
        {cases.map((item) => {
          const name = `${caseOf(caseIn(item)).name}${kindOf(item) === 'pll' ? ' perm' : ''}`;
          return (
            <Row key={item} chevron detail={said.includes(name) ? undefined : name} onPress={() => router.go(`train/case/${encodeURIComponent(item)}`)}>
              {turnText(turnsIn(caseWalk(item, choice?.alg ?? taught[item])).map(({ text }) => text).join(' '))}
            </Row>
          );
        })}
      </List>
    </div>
  );
}

/** One solve again, on the cube, step by step. It opens on the moment that's worth looking at. */
export function ReviewPage({ params }: PageProps) {
  const { progress, solving, settings, cues } = useApp();
  const router = useRouter();
  const active = useActive().value;
  const [id, asked] = params.solve.split(':');
  const { solve, review, lessons } = useReviewed(id);
  /** The steps being looked at. Null is the whole solve. */
  const [chosen, setChosen] = useState<readonly number[] | null>(null);
  /** They've tried it, so it's on to the next step. */
  const [seen, setSeen] = useState(false);
  const [editing, setEditing] = useState(false);
  const speed = settings.of('replaySpeed', 1, readSpeed);
  const [steps, film] = useMemo(() => (review?.steps.length ? [stepsOf(review, progress.pace.peek()), new Film(review, () => speed.peek())] : [null, null]), [review]);
  usePicture((picture) => film?.on(picture), [film]);
  useEffect(() => (active ? undefined : film?.pause()), [film, active]);
  const now = useComputed(() => (steps ? stepAt(steps, film.position.value) : -1));

  /** They've moved on to this step by themselves. The whole solve stays the whole solve. */
  const reach = (step: number) => {
    if (!chosen || chosen.includes(step)) return;
    cues.cue('tap');
    setChosen([step]);
    setSeen(false);
    film!.choose([step]);
  };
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
  const shown = steps?.steps.filter((_, i) => !chosen || chosen.includes(i)) ?? [];
  const time = shown.reduce((sum, step) => sum + (step.time ?? 0), 0);
  const looking = review ? lookingIn(review, chosen) : 0;
  const takeaway = review?.takeaway;
  const lesson = chosen?.length === 1 ? lessons?.[first] : undefined;
  const text = takeaway && chosen?.includes(takeaway.step) ? takeaway.text : lesson?.text;
  /** After one step comes the next. The whole solve, or all four pairs, is gone through from its first. */
  const next = chosen?.length === 1 ? first + 1 : first ?? 0;

  const playing = film?.playing.value;
  const playOrPause = () => (playing ? film!.pause() : film!.play());
  const pick = (i: number) => look(chosen?.length === 1 && first === i ? null : [i]);
  const turn = (by: 1 | -1) => {
    const step = film!.step(by);
    if (step !== null) reach(step);
  };

  return (
    <Page back corner={<IconButton icon="more" label="More about this solve" onPress={() => setEditing(true)} />} action={steps && lessons && (
      <>
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={playOrPause} />
        {lesson?.better && !seen
          ? <Button onPress={() => { setSeen(true); router.go(`better/${id}:${first}`); }}>{steps.steps[first].kind === 'cross' ? 'Redo the cross' : steps.steps[first].kind === 'pair' ? 'Redo this pair' : 'Practice it'}</Button>
          : next < review!.steps.length ? <Button onPress={() => look([next])}>{next > first ? 'Next step' : 'Step by step'}</Button>
            : <Button onPress={() => router.back()}>Done</Button>}
      </>
    )}>
      <CubeStage label="The solve" onPress={steps ? playOrPause : undefined}
        bar={steps && <StepBar data={steps} selected={chosen} position={film.position}
          onStep={pick}
          onScrub={(ms, when) => {
            reach(stepAt(steps, ms));
            film.scrub(ms);
            if (when === 'end') film.letGo();
          }} />} />
      <div class="review">
        {steps && <StepTabs data={steps} selected={chosen} now={now} onStep={pick} />}
        <div class="review-time">
          {steps && <IconButton icon="back" label="Last turn back" onPress={() => turn(-1)} />}
          <NumberDisplay size="result" read={() => (chosen ? tenths(time) : resultText(solve))} note={!chosen && solve.penalty === '+2' && '+2'} />
          {steps && <IconButton icon="forward" label="Next turn" onPress={() => turn(1)} />}
        </div>
        {looking > 0 && (
          <p class="small second review-split" data-step={chosen ? shown[0].kind : undefined}>
            <span><i /> Looking <b>{tenths(looking)}</b></span><span><i /> Turning <b>{tenths(cut(time) - cut(looking))}</b></span>
          </p>
        )}
        {!chosen && hasDate(solve) && <p class="body second review-line">{when(solve.at)}</p>}
        {text && <p key={text} class={classes('body review-line', lesson?.instead && 'second review-fact')}>{text}</p>}
        {lesson?.instead && <p key={lesson.instead} class="body review-instead">{lesson.instead}</p>}
        {lesson?.better && <Algorithms better={lesson.better} said={lesson.instead} />}
        {solve.turns > 0 && (review === null || review?.steps.length === 0) && <p class="body second review-line">Some of its turns are missing, so it can’t be played.</p>}
        {steps && lessons && <SpeedSlider speed={speed} onTick={() => cues.cue('tap')} />}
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
            <p class="body second centre review-scramble">
              {solve.scramble.split(' ').map((turn, i) => <span key={i} data-prime={isPrime(turn) || undefined}>{turnText(turn)} </span>)}
            </p>
            <Button onPress={() => { solving.again(solve); router.tab('solve'); }}>Solve it again</Button>
          </>
        )}
      </SolveSheet>
    </Page>
  );
}
