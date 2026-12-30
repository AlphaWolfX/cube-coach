import type { Training } from '../../app/training';
import type { ItemId } from '../../training';

/**
 * How a case stands, in the same words as Progress. new: never done in one look. wrong: it keeps going wrong. slow: known,
 * and slower than the others. Uses signals.
 */
export function standing({ records }: Training, item: ItemId): 'new' | 'learning' | 'known' | 'slow' | 'wrong' {
  const now = records.value.get(item)?.standing ?? 'never';
  return now === 'never' ? 'new' : now === 'messy' ? 'wrong' : now === 'good' ? 'known' : now;
}
