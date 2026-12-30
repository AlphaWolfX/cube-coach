import { useMemo } from 'preact/hooks';
import { useApp, useRouter } from '../../app/context';
import { SIZES, practiceDays } from '../../progress';
import { formatTime } from '../../solve/stats';
import { Sheet } from '../../ui';

export interface AveragesSheetProps { open: boolean; onClose: () => void }

/** Every average with its best, and the days they practised. */
export function AveragesSheet(props: AveragesSheetProps) {
  return <Sheet {...props} label="Averages"><div class="stack"><AveragesTable leave={props.onClose} /><Calendar /></div></Sheet>;
}

function AveragesTable({ leave }: { leave: () => void }) {
  const { averages } = useApp().progress;
  const router = useRouter();
  return (
    <table class="averages body">
      <thead class="small second"><tr><th /><th scope="col">Now</th><th scope="col">Best</th></tr></thead>
      <tbody>
        {SIZES.filter((size) => averages.solves.length >= size).map((size) => {
          const best = averages.best(size);
          const time = formatTime(best && best.value);
          return (
            <tr key={size}>
              <th scope="row" class="second">{size === 1 ? 'Single' : `Average of ${size.toLocaleString()}`}</th>
              <td>{formatTime(averages.at(size))}</td>
              <td class="strong">{size === 1 && best
                ? <button type="button" aria-label={`${time}. See this solve`} onClick={() => { leave(); router.go(`review/${best.id}`); }}>{time}</button> : time}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const WEEKS = 18;

/** A square for each day, a column for each week. The more was done, the lighter. */
function Calendar() {
  const { progress, training } = useApp();
  const { solves } = progress.averages;
  const weeks = useMemo(() => {
    const drills = (training.peek()?.practised ?? []).map((at) => ({ id: '', at }));
    return practiceDays([...solves, ...drills], new Date(), { weeks: WEEKS });
  }, [solves]);
  const days = weeks.flat();
  return (
    <div class="calendar small second" role="img" aria-label={`Practiced on ${days.filter(({ count }) => count).length} of the last ${days.length} days`}>
      {weeks.flatMap((week, w) => [
        ...week.map(({ date, shade }) => <i key={date.getTime()} style={{ '--shade': shade, gridArea: `${((date.getDay() + 6) % 7) + 1} / ${w + 1}` }} />),
        // Named where it begins, unless there's no room for the name.
        week[0].date.getDate() <= 7 && w < WEEKS - 1
          && <span key={`month ${w}`} style={{ gridArea: `8 / ${w + 1}` }}>{week[0].date.toLocaleDateString(undefined, { month: 'short' })}</span>,
      ])}
    </div>
  );
}
