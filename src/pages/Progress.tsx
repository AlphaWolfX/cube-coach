import './Progress.css';
import { signal } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import type { Solve } from '../solve/solve';
import { average, best, formatTime } from '../solve/stats';
import { Button, CubeStage, Facts, GROUP_NAMES, LongList, NumberDisplay, Row, Sheet, SplitChart, type StepGroup, TrendChart, inGroup } from '../ui';
import { remove } from './changes';
import { CubeSign } from './CubeSign';
import { averages, resultSpoken, resultText, when } from './numbers';

/** The longest average there are enough solves for is the one that counts. */
const SIZES = [50, 12, 5];
/** How much of the list there is. Kept while looking at something else. */
const drawn = signal(40);

/** The current average, how it's going, where the time goes, and every solve. */
export function ProgressPage() {
  const { library, open } = useApp();
  const router = useRouter();
  const solves = library.current.value;
  const problem = library.problem.value;

  if (!solves.length && (library.loaded.value || problem)) {
    return (
      <Page tabs corner={<CubeSign />} action={problem ? <Button onPress={() => void open()}>Try again</Button>
        : <Button onPress={() => router.tab('solve')}>Do your first solve</Button>}>
        {problem ? <p class="body centre progress-problem" role="alert">{problem}</p> : <CubeStage label="Your cube" />}
      </Page>
    );
  }
  return (
    <Page tabs scroll corner={<CubeSign />}>
      <Overview solves={solves} />
      {problem && (
        <div role="alert"><button type="button" class="body centre progress-note" onClick={() => void open()}>{problem} <span class="strong">Try again</span></button></div>
      )}
      <LongList items={solves} drawn={drawn} label="Solves" row={(solve) => (
        <Row key={solve.id} label={`${resultSpoken(solve)}, ${when(solve.at)}`} after={when(solve.at)}
          onPress={() => router.go(`review/${solve.id}`)} onDelete={() => remove(library, solve)}><Result solve={solve} /></Row>
      )} />
    </Page>
  );
}

/** What it counts as, and quietly why it isn't simply the time. */
function Result({ solve }: { solve: Solve }) {
  const why = solve.penalty === 'DNF' ? formatTime(solve.time) : solve.penalty;
  return <><span class="strong">{resultText(solve)}</span>{why && <span class="small second"> {why}</span>}</>;
}

/** Simple numbers from the solves themselves, until src/progress brings better ones. */
function Overview({ solves }: { solves: readonly Solve[] }) {
  const { steps } = useApp().solving.usualSteps.value;
  const [open, setOpen] = useState(false);
  const size = SIZES.find((n) => solves.length >= n);
  const now = size ? average(solves, size) : null;

  const points = useMemo(() => {
    const smooth = Math.min(size ?? 5, 12);
    return Array.from({ length: Math.max(0, solves.length - smooth + 1) }, (_, back) => ({
      value: average(solves.slice(back, back + smooth), smooth) ?? Infinity,
      note: new Date(solves[back].at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    })).filter(({ value }) => Number.isFinite(value)).reverse();
  }, [solves, size]);
  const split = useMemo(() => (Object.keys(GROUP_NAMES) as StepGroup[]).map((kind) =>
    ({ kind, time: inGroup(steps, kind).reduce((sum, i) => sum + steps[i].usual, 0) })), [steps]);

  // Too few for an average: the list says it all.
  if (now === null) return <div class="progress-few" />;
  return (
    <div class="progress-top">
      <div>
        <NumberDisplay read={() => formatTime(now)} label={`Average of ${size}: ${formatTime(now)}. More numbers`} onPress={() => setOpen(true)} />
        <p class="small second centre" aria-hidden="true">Average of {size}</p>
      </div>
      {points.length > 1 && <TrendChart points={points} format={(ms) => String(Math.round(ms / 1_000))} label="Average" />}
      <SplitChart steps={split} />
      <Sheet open={open} onClose={() => setOpen(false)} label="Averages">
        <Facts facts={[{ name: 'Best', value: formatTime(best(solves)) }, ...averages(solves, SIZES.filter((n) => n < size!).reverse())]} />
      </Sheet>
    </div>
  );
}
