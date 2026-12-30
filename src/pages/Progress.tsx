import './Progress.css';
import { useMemo } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import { STEP_ORDER } from '../app/solving';
import type { Solve } from '../solve/solve';
import { average, best, formatResult, formatTime, result } from '../solve/stats';
import { Button, CubeStage, Facts, GROUP_NAMES, LongList, NumberDisplay, Row, SplitChart, type StepGroup, TrendChart, groupOf, toast } from '../ui';
import { CubeSign } from './CubeSign';
import { averages, when } from './numbers';

/** The longest average there are enough solves for is the one that counts. */
const SIZES = [50, 12, 5];

/** The current average, how it's going, where the time goes, and every solve. */
export function ProgressPage() {
  const { library, problem } = useApp();
  const router = useRouter();
  const solves = library.current.value;
  const deleted = library.deleted.value;

  if (problem.value) return <Page tabs corner={<CubeSign />}><p class="body centre progress-problem" role="alert">{problem.value}</p></Page>;
  if (library.loaded.value && !solves.length && !deleted.length) {
    return (
      <Page tabs corner={<CubeSign />} action={<Button onPress={() => router.tab('solve')}>Do your first solve</Button>}>
        <CubeStage label="Your cube" />
      </Page>
    );
  }
  return (
    <Page tabs scroll corner={<CubeSign />}>
      <Overview solves={solves} />
      <LongList items={solves} label="Solves" row={(solve) => (
        <Row key={solve.id} after={when(solve.at)} onPress={() => router.go(`review/${solve.id}`)} onDelete={() => {
          void library.remove(solve.id);
          toast('Deleted', () => void library.bringBack(solve.id));
        }}><span class="strong">{formatResult(solve)}</span></Row>
      )} />
      {deleted.length > 0 && (
        <>
          <p class="small second progress-deleted">Deleted, kept for 30 days</p>
          <LongList items={deleted} label="Deleted solves" row={(solve) => (
            <Row key={solve.id} after={<Button kind="quiet" onPress={() => void library.bringBack(solve.id)}>Bring back</Button>}>
              <span class="second">{formatResult(solve)}</span>
            </Row>
          )} />
        </>
      )}
    </Page>
  );
}

/** Simple numbers from the solves themselves, until src/progress brings better ones. */
function Overview({ solves }: { solves: readonly Solve[] }) {
  const usual = useApp().solving.usual.value;
  const size = SIZES.find((n) => solves.length >= n);
  const now = size ? average(solves, size) : null;

  const points = useMemo(() => {
    const smooth = Math.min(size ?? 5, 12);
    return Array.from({ length: Math.max(0, solves.length - smooth + 1) }, (_, back) => ({
      value: average(solves.slice(back, back + smooth), smooth) ?? Infinity,
      single: result(solves[back]),
      note: new Date(solves[back].at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    })).filter(({ value }) => Number.isFinite(value)).reverse();
  }, [solves, size]);
  const split = useMemo(() => (Object.keys(GROUP_NAMES) as StepGroup[]).map((kind) =>
    ({ kind, time: usual.reduce((sum, time, i) => sum + (groupOf(STEP_ORDER[i]) === kind ? time : 0), 0) })), [usual]);

  // Too few for an average: the list says it all.
  if (now === null) return <div class="progress-few" />;
  return (
    <div class="progress-top">
      <div>
        <NumberDisplay read={() => formatTime(now)} label={`Average of ${size}`} />
        <p class="small second centre" aria-hidden="true">Average of {size}</p>
        <Facts facts={[{ name: 'Best', value: formatTime(best(solves)) }, ...averages(solves, SIZES.filter((n) => n < size!).reverse())]} />
      </div>
      {points.length > 1 && <TrendChart points={points} format={(ms) => String(Math.round(ms / 1_000))} label="Average" />}
      <SplitChart steps={split} />
    </div>
  );
}
