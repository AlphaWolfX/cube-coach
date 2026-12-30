import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import type { Lesson } from '../../app/lessons';
import type { Review } from '../../review';
import type { Solve } from '../../solve/solve';

/**
 * A stored solve, taken apart, and what there is to say about each of its steps. Both are undefined
 * until they're known. `review` is null if its turns are missing.
 */
export function useReviewed(id = ''): { solve?: Solve; review?: Review | null; lessons?: readonly Lesson[] } {
  const { library, reviews, training } = useApp();
  const solve = library.find(id);
  const [review, setReview] = useState<Review | null>();
  const [lessons, setLessons] = useState<readonly Lesson[]>();
  const ready = training.value;
  // Once they've chosen an algorithm, or kept theirs, it isn't suggested any more.
  const preferred = ready?.preferred.value;
  useEffect(() => { if (solve) void reviews.of(solve).then(setReview); }, [solve?.id]);
  useEffect(() => {
    if (!review || !ready || !preferred) return;
    let isLatest = true;
    // Without them the solve can still be played.
    reviews.lessons(review, ready.knows.peek(), preferred).then((found) => { if (isLatest) setLessons(found); }, (error) => { console.error(error); setLessons([]); });
    return () => { isLatest = false; };
  }, [review, ready, preferred]);
  return { solve, review, lessons };
}
