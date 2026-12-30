import './Progress.css';
import { useMemo } from 'preact/hooks';
import { useApp, useRouter } from '../app/context';
import { Page } from '../app/Pages';
import type { Solve } from '../solve/solve';
import { average, formatResult, formatTime, result } from '../solve/stats';
import { Button, LongList, NumberDisplay, Row, TrendChart, toast } from '../ui';
import { CubeSign } from './CubeSign';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** The longest average there are enough solves for. */
const SIZES = [100, 50, 12, 5];

export function ProgressPage() {
  const { library } = useApp();
  const router = useRouter();
  const solves = library.current.value;
  const deleted = library.deleted.value;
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

  const row = (solve: Solve) => (
    <Row key={solve.id} detail={when(solve.at)} chevron onPress={() => router.go(`review/${solve.id}`)} onDelete={() => {
      void library.remove(solve.id);
      toast('Deleted', () => void library.bringBack(solve.id));
    }}><span class="strong">{formatResult(solve)}</span></Row>
  );

  if (library.loaded.value && !solves.length && !deleted.length) {
    return <Page tabs corner={<CubeSign />} action={<Button onPress={() => router.tab('solve')}>Do your first solve</Button>}>{null}</Page>;
  }
  return (
    <Page tabs scroll corner={<CubeSign />}>
      <div class="progress-top">
        {now !== null && <NumberDisplay read={() => formatTime(now)} label={`Average of ${size}`} />}
        {points.length > 1 && <TrendChart points={points} format={(ms) => String(Math.round(ms / 1_000))} label="Average" />}
      </div>
      <LongList items={solves} row={row} label="Solves" />
      {deleted.length > 0 && (
        <>
          <p class="small second progress-deleted">Deleted, kept for 30 days</p>
          <LongList items={deleted} label="Deleted solves" row={(solve) => (
            <Row key={solve.id} detail={when(solve.at)} after={<Button kind="quiet" onPress={() => void library.bringBack(solve.id)}>Bring back</Button>}>
              {formatResult(solve)}
            </Row>
          )} />
        </>
      )}
    </Page>
  );
}
