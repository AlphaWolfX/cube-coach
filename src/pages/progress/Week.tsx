import { useApp, useRouter } from '../../app/context';
import { Row } from '../../ui';

/**
 * What this week is about, as one row below the steps: the one thing furthest from the goal with the number that matters,
 * how it's doing against last week, and the way to work on it. It stays the same from Monday to Sunday. Its room is kept
 * until it's known, so nothing below moves when it arrives; with too few solves to tell there's no row at all.
 */
export function WeekRow() {
  const { training } = useApp();
  const router = useRouter();
  const now = training.value;
  if (!now?.isWeekKnown) return <li class="row progress-week-wait" aria-hidden="true" />;
  const words = now.weekText;
  if (!words) return null;
  const { line, name, figure, change, better } = words;
  const session = now.isUnderWay ? now.session() : null;
  // It leads to practice for as long as that begins with this, and not with something else.
  const leads = now.isOfWeek(session ? session.part.value : now.plan.value[0]);
  return (
    <Row chevron={leads} after={figure} onPress={leads ? () => router.go('train/session') : undefined}
      label={`${leads ? `${session ? 'Continue' : 'Practice'}: ` : ''}${line}${change && `. ${change}`}`}
      detail={change && <span class="progress-week-change" data-better={better ?? undefined}>{change}</span>}>
      This week: {name}
    </Row>
  );
}
