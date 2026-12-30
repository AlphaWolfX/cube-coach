import type { Training } from '../../app/training';
import { type ItemId, isKnown } from '../../training';

/** Whether a case is known, being learned or new. Uses signals. */
export function standing({ skills, knows }: Training, item: ItemId): 'new' | 'learning' | 'known' {
  const skill = skills.value.get(item)!;
  return isKnown(skill, new Set(knows.value)) ? 'known' : skill.goes ? 'learning' : 'new';
}
