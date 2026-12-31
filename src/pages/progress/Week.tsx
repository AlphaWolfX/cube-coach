import { useApp, useRouter } from '../../app/context';
import { Button } from '../../ui';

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
  const start = now.isUnderWay ? 'Continue' : 'Practice';
  return (
    <div class="progress-week">
      <p class="body strong centre">{line}</p>
      {change && <p class="small second centre" data-better={better ?? undefined}>{change}</p>}
      <Button kind="beside" label={`${start}: ${line}`} onPress={() => router.go('train/session')}>{start}</Button>
    </div>
  );
}
