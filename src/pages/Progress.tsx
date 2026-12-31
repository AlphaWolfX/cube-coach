import './progress/Progress.css';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { plural } from '../app/words';
import { Page } from '../app/Pages';
import { LATEST, type StepAverages, formatSeconds, hasDate, levelSize, stepAverages, towardsTarget } from '../progress';
import type { Solve } from '../solve/solve';
import { formatTime } from '../solve/stats';
import { weeksText } from '../training';
import { Button, CubeStage, GROUP_NAMES, Icon, LongList, NumberDisplay, Row, Segmented, SplitChart, type StepGroup, TrendChart } from '../ui';
import { remove } from './changes';
import { CubeSign } from './CubeSign';
import { GoalSheet } from './GoalSheet';
import { resultSpoken, resultText, tenths, when } from './numbers';
import { AlgorithmsRow } from './progress/Algorithms';
import { AveragesSheet } from './progress/Averages';
import { StepSheet } from './progress/Step';
import { Week } from './progress/Week';
import { BackupSheet } from './settings/Backup';

/** What they average, how it's going, where the time goes, and every solve. */
export function ProgressPage() {
  const { library, open, whole } = useApp();
  const router = useRouter();
  const solves = library.current.value;
  const problem = library.problem.value;

  if (!solves.length && (library.loaded.value || problem)) {
    return (
      <Page tabs corner={<CubeSign />} action={problem ? <Button onPress={() => void open()}>Try again</Button>
        : (
          <>
            <Button onPress={() => router.tab('solve')}>Do your first solve</Button>
            <Button kind="quiet" onPress={() => router.go('settings')}>Import earlier ones</Button>
          </>
        )}>
        {problem ? <p class="body centre progress-problem" role="alert">{problem}</p> : <CubeStage label="Your cube" />}
      </Page>
    );
  }
  // A moment, until what was worked out before is read: then it's all there at once, and not in pieces.
  if (solves.length && !whole.value) return <Page tabs scroll corner={<CubeSign />}>{null}</Page>;
  return (
    <Page tabs scroll corner={<CubeSign />}>
      <Overview />
      <Notice />
      <LongList items={solves} label="Solves" row={(solve) => {
        const day = hasDate(solve) ? when(solve.at) : '';
        return (
          <Row key={solve.id} label={[resultSpoken(solve), day].filter(Boolean).join(', ')} after={day}
            onPress={() => router.go(`review/${solve.id}`)} onDelete={() => remove(library, solve)}><Result solve={solve} /></Row>
        );
      }} />
    </Page>
  );
}

/** What it counts as, and quietly why it isn't simply the time. */
function Result({ solve }: { solve: Solve }) {
  const why = solve.penalty === 'DNF' ? formatTime(solve.time) : solve.penalty;
  return <><span class="strong">{resultText(solve)}</span>{why && <span class="small second"> {why}</span>}</>;
}

/** With fewer solves than this, all of them are about as good as the latest. */
const CHOICE_FROM = 100;
/** Under this many there are no averages of the steps. */
const LEAST = 5;
const NOTHING = { thinking: 0, turning: 0 };

function Overview() {
  const { library, progress, settings } = useApp();
  const [sheet, setSheet] = useState<'averages' | 'goal' | StepGroup | null>(null);
  const { averages } = progress;
  const reviewed = progress.reviewed.value;
  const goal = progress.goal.time.value;
  const overview = progress.overview.value;
  const range = settings.of<'latest' | 'all'>('chartRange', 'latest');
  const choice = averages.solves.length > CHOICE_FROM;
  const last = choice && range.value === 'latest' ? LATEST : Infinity;
  useEffect(() => { progress.lookBack(last).catch(console.error); }, [progress, averages.solves, reviewed, goal, last]);

  // The latest say what's usual now, which is also what the average above goes by.
  const lastSteps = choice && range.value === 'all' ? Infinity : LATEST;
  const steps = useMemo(() => stepAverages(reviewed, lastSteps), [reviewed, lastSteps]);
  const groups = Object.keys(GROUP_NAMES) as StepGroup[];
  const size = levelSize(averages);
  // Too few for an average: the list says it all.
  if (!size) return <div class="progress-few"><AlgorithmsRow /></div>;
  const now = formatTime(averages.at(size));
  const line = overview && (overview.changed ?? towardsTarget(averages, goal))?.text;
  const weeks = overview && weeksText(overview.pace);
  const close = () => setSheet(null);
  /** Still being worked out, after a new version or an import. */
  const isComing = !steps && !progress.loaded.value && averages.solves.slice(-LATEST).filter(({ complete }) => complete).length >= LEAST;
  return (
    <div class="progress-top">
      <Week />
      <div>
        <NumberDisplay read={() => now} label={`Average of ${size}: ${now}. More averages`} onPress={() => setSheet('averages')} />
        <p class="small second progress-size" aria-hidden="true">Average of {size}<Icon name="forward" size={14} /></p>
      </div>
      {line !== undefined && <p class="body centre progress-line">{line}</p>}
      {choice && (
        <Segmented label="Solves to go by" value={range.value} onChange={(value) => { range.value = value; }}
          options={[{ value: 'latest', text: `Last ${LATEST}` }, { value: 'all', text: 'All' }]} />
      )}
      {(steps || isComing) && (
        <div class="progress-steps" data-coming={!steps || undefined}>
          <SplitChart rows={groups.map((kind) => ({ kind, name: GROUP_NAMES[kind], ...(steps?.[kind] ?? NOTHING) }))} onRow={(i) => setSheet(groups[i])} />
          {steps?.mistakes && <Mistakes {...steps.mistakes} />}
          {steps?.rotations && steps.rotations.each >= 0.05 && <p class="small second progress-mistakes">{steps.rotations.each.toFixed(1)} rotations a solve in F2L</p>}
        </div>
      )}
      <AlgorithmsRow />
      <div class="progress-chart">
        {overview?.chart && (
          <TrendChart data={overview.chart} label="Your solves over time" goal={{ at: goal, text: weeks ? `${formatSeconds(goal)} in ${weeks}` : `Goal ${formatSeconds(goal)}`, onPress: () => setSheet('goal') }}
            describe={({ id, y }) => {
              const solve = library.find(id);
              return `${formatTime(y)}${solve && hasDate(solve) ? `  ${when(solve.at)}` : ''}`;
            }} />
        )}
      </div>
      <AveragesSheet open={sheet === 'averages'} onClose={close} />
      <GoalSheet open={sheet === 'goal'} onClose={close} />
      {steps && groups.map((kind) => <StepSheet key={kind} step={kind} averages={steps} last={last} open={sheet === kind} onClose={close} />)}
    </div>
  );
}

/** What they cost isn't in the steps above. */
const Mistakes = ({ count, solves, cost }: NonNullable<StepAverages['mistakes']>) => (
  <p class="small second progress-mistakes">{plural(count, 'mistake')} in {solves} solves, {tenths(cost)} s{count > 1 && ' each'}</p>
);

/** Only one phone has them. That's worth saying once there's something to lose. */
const WORTH_KEEPING = 25;
/** Being offline for a while is no reason to worry. */
const PATIENCE_MS = 86_400_000;

/** What stands between the solves and being safe, if anything, with the way to put it right. */
function Notice() {
  const { library, backup, open, settings, trouble, retry } = useApp();
  const [opened, setOpened] = useState(false);
  const seen = settings.of('backupSeen', false);
  const problem = library.problem.value;
  const failing = backup && Date.now() - (backup.lastAt.value ?? 0) > PATIENCE_MS ? backup.problem.value : '';
  const missing = backup?.state.value === 'off' && !seen.value && library.current.value.length >= WORTH_KEEPING;
  const say = (text: string, act: string, onPress: () => void) => (
    <button type="button" class="body centre progress-note" onClick={onPress}>{text} <span class="strong">{act}</span></button>
  );
  return (
    <>
      {problem ? <div role="alert">{say(problem, 'Try again', () => void open())}</div>
        : trouble.value ? say(trouble.value, 'Try again', retry)
        : failing ? say(failing, 'Backup', () => setOpened(true))
          : (missing || opened) && say('These are only on this phone.', 'Back up', () => { setOpened(true); })}
      {backup && <BackupSheet open={opened} onClose={() => { setOpened(false); seen.value = true; }} />}
    </>
  );
}
