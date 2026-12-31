import { useApp, useRouter } from '../../app/context';
import { Button, Icon } from '../../ui';

/**
 * What this week is about: the one thing furthest from the goal, how it's doing against last week, and the way to work
 * on it. It stays the same from Monday to Sunday. Nothing at all until there are enough solves to tell.
 */
export function Week() {
  const { training } = useApp();
  const router = useRouter();
  const now = training.value;
  const words = now?.weekText;
  if (!now || !words) return null;
  const { line, change, better } = words;
  const session = now.isUnderWay ? now.session() : null;
  // The button is there for as long as it leads to this, and not to something else.
  const leads = now.isOfWeek(session ? session.part.value : now.plan.value[0]);
  const start = session ? 'Continue' : 'Practice';
  return (
    <div class="progress-week">
      <p class="body strong">{now.week.value?.isMet && <Icon name="check" size={18} />}{line}</p>
      {change && <p class="small second" data-better={better ?? undefined}>{change}</p>}
      {leads && <Button kind="beside" label={`${start}: ${line}`} onPress={() => router.go('train/session')}>{start}</Button>}
    </div>
  );
}
