/** A sentence on a page has this many words at most: it's read in a glance up from the cube. */
export const MOST_WORDS = 8;

const wordsIn = (text: string): number => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/**
 * A thought as it's written on a page: all of it if that's eight words, otherwise as many of its first sentences as
 * that, otherwise the start of its first one. The voice says all of it, and the cube shows the rest.
 */
export function atAGlance(text: string): string {
  if (wordsIn(text) <= MOST_WORDS) return text;
  const [first, ...rest] = text.split(/(?<=[.!?]) /);
  if (wordsIn(first) > MOST_WORDS) {
    const start = /^(.*?)[,:;] /.exec(first)?.[1] ?? '';
    return start && wordsIn(start) <= MOST_WORDS ? `${start}.` : '';
  }
  let kept = first;
  for (const next of rest) {
    if (wordsIn(`${kept} ${next}`) > MOST_WORDS) break;
    kept = `${kept} ${next}`;
  }
  return kept;
}
