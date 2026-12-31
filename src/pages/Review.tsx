import './Review.css';
import { useComputed } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { PageProps } from '../app/router';
import { useApp, useRouter } from '../app/context';
import { useActive, usePicture } from '../app/hooks';
import type { Way } from '../app/lessons';
import { lookingIn, readRedone, stepsOf } from '../app/steps';
import { Page } from '../app/Pages';
import type { Face } from '../cube/state';
import { hasDate } from '../progress';
import { formatTime } from '../solve/stats';
import {
  Button, CubeStage, Facts, GROUP_NAMES, Icon, IconButton, NumberDisplay, Patterns, SpeedSlider, StepBar, StepTabs, type SolveSteps, type StepGroup, inGroup,
  isPrime, readSpeed, stepAt, stepName, turnText,
} from '../ui';
import { resultText, tenths, when, whenExactly } from './numbers';
import { Film } from './review/film';
import { useReviewed } from './review/reviewed';
import { SolveSheet } from './SolveSheet';

/** The steps an address asks for: `3` is one, `f2l` is all four pairs. */
const chosenBy = (steps: SolveSteps, asked: string): number[] =>
  (asked in GROUP_NAMES ? inGroup(steps.steps, asked as StepGroup) : [Number(asked)]);

/** Without what isn't shown, so that the two times add up to the one above them. */
const cut = (ms: number) => Math.floor(ms / 100) * 100;

/** A small dot in the color of the edge that drops in. A little lighter than on the cube, or blue would be lost. */
const DOTS: Partial<Record<Face, string>> = { R: '#ff4338', F: '#2fd43a', L: '#ff8a1f', B: '#3f8dff' };

/** About how wide turns in brackets are, in heights of their letters: the turns, the space between them, and the brackets. Rather too much than too little. */
const turnWidth = (text: string) => 0.7 + (/^[Mmr]/.test(text) ? 0.2 : 0) + (text.includes('2') ? 0.64 : isPrime(text) ? 0.28 : 0);
const groupWidth = (turns: readonly string[]) => turns.reduce((sum, text) => sum + turnWidth(text), 0) + (turns.length - 1) * 0.26 + 0.9;
const lineWidth = (groups: Way['groups'], gap = 0.8) => groups.reduce((sum, turns) => sum + groupWidth(turns), 0) + (groups.length - 1) * gap;
/** More than this is hard to read on one line. */
const MOST_IN_LINE = 20;
/** The width of the wider of two lines, broken where they come out most alike. */
const inTwo = (groups: Way['groups']) => Math.min(...groups.map((_, i) => Math.max(lineWidth(groups.slice(0, i + 1)), lineWidth(groups.slice(i + 1)))));

/** One way through a step: whose it is, its patterns, and how many turns that is. Letters get smaller before they need a second line. */
function WayRow({ who, way, at, fine, onGroup }: { who: string; way: Way; /** The turn that's due, while this one is on the cube. */ at?: number; fine?: boolean; onGroup: (group: number) => void }) {
  const { name, groups, marks, count } = way;
  // Turns that weren't thought of in pieces have no brackets either.
  const isLoose = groups.every(({ length }) => length === 1);
  const wide = lineWidth(groups, isLoose ? 0.2 : 0.8) - (isLoose ? 0.8 * groups.length : 0);
  const lines = wide > MOST_IN_LINE && !isLoose ? 2 : 1;
  return (
    <div class="review-way" data-who={who} data-loose={isLoose || undefined}>
      <span class="body second">{who}</span>
      {name && <b class="body">{name}</b>}
      <div class="review-turns" data-lines={lines} style={{ '--wide': (lines > 1 ? inTwo(groups) : wide).toFixed(2) }}>
        {groups.length > 0 && <Patterns groups={groups} size={17} at={at} onGroup={onGroup}
          marks={at === undefined ? marks?.map((one) => one && { ...(one.mark && { mark: one.mark }), ...(one.dot && { dot: DOTS[one.dot] }) }) : undefined} />}
      </div>
      <span class="review-count body number">{count}{fine && <span class="review-fine"><Icon name="check" size={18} /><span class="sr">Well done</span></span>}</span>
    </div>
  );
}

/** Two colors are one name, so it never breaks between them. */
const readable = (text: string) => turnText(text).replaceAll('-', '\u2011');

/** A longer sentence is written smaller, so that it takes two lines at most. */
const lengthOf = ({ length }: string, most: number) => (length > 78 ? 'very' : length > most ? 'yes' : undefined);

/** One solve again, on the cube, step by step: what they did, what's best, and the moment that matters. Nothing plays by itself. */
export function ReviewPage({ params }: PageProps) {
  const { progress, solving, settings, cues } = useApp();
  const router = useRouter();
  const active = useActive().value;
  const [id, asked] = params.solve.split(':');
  const { solve, review, lessons } = useReviewed(id);
  const redone = settings.of('redone', [], readRedone).value;
  const [editing, setEditing] = useState(false);
  const speed = settings.of('replaySpeed', 1, readSpeed);
  const [steps, film] = useMemo(() => (review?.steps.length ? [stepsOf(review, progress.pace.peek()), new Film(review, () => speed.peek())] : [null, null]), [review]);
  const isReady = !!film && !!lessons;
  /** The steps being looked at. Null is the whole solve. */
  const chosen = film?.steps.value ?? null;
  // Until it's known what to show, the cube stays as it is.
  usePicture((picture) => (isReady ? film.on(picture) : undefined), [film, isReady]);
  useEffect(() => (active ? undefined : film?.pause()), [film, active]);
  const now = useComputed(() => (steps ? stepAt(steps, film.position.value) : -1));

  /** They've moved on to this step by themselves. */
  const reach = (step: number) => { if (film!.reach(step)) cues.feel('tap'); };
  /** Stands still where these steps begin, or at the moment one is about. Null is the whole solve. */
  const look = (which: readonly number[] | null) => {
    film!.choose(which);
    film!.go();
  };
  if (isReady) film.teach(lessons);
  useEffect(() => {
    if (!isReady) return;
    const { takeaway } = review!;
    look(asked ? chosenBy(steps, asked) : takeaway ? [takeaway.step] : null);
    return () => film.pause();
  }, [film, isReady]);

  if (!solve) return <Page back>{null}</Page>;
  const first = chosen?.length === 1 ? chosen[0] : -1;
  const shown = review?.steps.filter((_, i) => !chosen || chosen.includes(i)) ?? [];
  const time = shown.reduce((sum, { start, end }) => sum + end - start, 0);
  const looking = shown.reduce((sum, step) => sum + lookingIn(step), 0);
  /** As the hands count them: a half turn or a slice is one. For a solve that can't be taken apart, what was kept with it. */
  const turns = review?.steps.length ? shown.reduce((sum, step) => sum + step.turns, 0) : solve?.turns ?? 0;
  /** Times the whole cube was turned. Nothing to show without a gyro, or with none. */
  const rotations = shown.reduce((sum, step) => sum + (step.rotations ?? 0), 0);
  const lesson = lessons?.[first];
  /** Steps there's still something to win in, the most first. */
  const worth = lessons?.flatMap(({ better, saves }, i) => (better && !redone.includes(`${id}:${i}`) ? [{ i, saves }] : [])).toSorted((a, b) => b.saves - a.saves).map(({ i }) => i) ?? [];
  const [next] = worth;

  const playing = film?.playing.value;
  const playOrPause = () => (playing ? film!.pause() : film!.play());
  const pick = (i: number) => look(first === i ? null : [i]);
  const turn = (by: 1 | -1) => {
    const step = film!.step(by);
    if (step !== null) reach(step);
  };
  /** The place of the first turn of a pattern. */
  const beginningOf = ({ groups }: Way, group: number) => groups.slice(0, group).reduce((sum, { length }) => sum + length, 0);
  const { yours, best } = lesson ?? {};
  /** The whole solve's turns, counted the same way as each step's. */
  const all = review?.steps.length ? review.turnCount : solve.turns;

  return (
    <Page back corner={<IconButton icon="more" label="More about this solve" onPress={() => setEditing(true)} />} action={isReady && (
      worth.includes(first) ? <Button onPress={() => router.go(`better/${id}:${first}`)}>{lesson!.better!.redo}</Button>
        : next !== undefined ? <Button onPress={() => look([next])}>Next: {steps.steps[next].kind === 'mistake' ? lessons[next].better!.redo.replace(/^Redo (the )?/, '') : stepName(steps.steps, next)}</Button>
          : <Button onPress={() => router.back()}>Done</Button>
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
        {steps && <StepTabs data={steps} selected={chosen} now={now} worth={worth} onStep={pick} />}
        <div class="review-time">
          <NumberDisplay size="result" read={() => (chosen ? tenths(time) : resultText(solve))} note={!chosen && solve.penalty === '+2' && '+2'} />
          {steps && (
            <p class="small second review-split" data-step={chosen ? shown[0].kind : undefined}>
              <span><i /> Looking <b>{tenths(looking)}</b></span><span><i /> Turning <b>{tenths(cut(time) - cut(looking))}</b></span>
              <span><b>{turns}</b> {turns === 1 ? 'turn' : 'turns'}</span>
              {rotations > 0 && <span><b>{rotations}</b> {rotations === 1 ? 'rotation' : 'rotations'}</span>}
            </p>
          )}
        </div>
        <div key={first} class="review-said">
          {!chosen && hasDate(solve) && <p class="body second">{when(solve.at)}</p>}
          {lesson?.fact && <p class="body second">{readable(lesson.fact)}</p>}
          {lesson?.line && <p class="review-line" data-long={lengthOf(lesson.line, lesson.fact ? 30 : 56)}>{readable(lesson.line)}</p>}
          {solve.turns > 0 && (review === null || review?.steps.length === 0) && <p class="body second">Some of its turns are missing, so it can’t be played.</p>}
        </div>
        <div class="review-ways">
          {yours && <WayRow who="You" way={yours} fine={lesson!.fine} onGroup={(group) => film!.before(yours.at[beginningOf(yours, group)])} />}
          {best && <WayRow who="Best" way={best} at={film!.best.value ?? undefined} onGroup={(group) => film!.beforeBest(best, beginningOf(best, group))} />}
        </div>
        {isReady && (
          <div class="review-play">
            <IconButton icon="back" label="Last turn back" onPress={() => turn(-1)} />
            <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} filled onPress={playOrPause} />
            <IconButton icon="forward" label="Next turn" onPress={() => turn(1)} />
            <SpeedSlider speed={speed} onTick={() => cues.feel('tap')} />
          </div>
        )}
      </div>
      <SolveSheet solve={solve} open={editing} onClose={() => setEditing(false)} onDeleted={() => router.back()}>
        {hasDate(solve) && <p class="body second centre">{whenExactly(solve.at)}</p>}
        {solve.turns > 0 && (
          <Facts facts={[
            { name: 'Turns', value: String(all) },
            { name: 'Turns a second', value: ((all * 1_000) / Math.max(1, solve.time)).toFixed(1) },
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
