import type { Training } from '../../app/training';
import type { ItemId } from '../../training';

/** Whether a case is known, being learned or new. Uses signals. */
export function standing({ skills, knows }: Training, item: ItemId): 'new' | 'learning' | 'known' {
  const { goes, hunch } = skills.value.get(item)!;
  return knows.value.includes(item) ? 'known' : goes || hunch ? 'learning' : 'new';
}
