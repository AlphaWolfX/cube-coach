import { useEffect, useState } from 'preact/hooks';
import { useApp } from '../../app/context';
import type { Lesson } from '../../app/lessons';
import type { ReviewProblem } from '../../app/reviews';
import type { Review } from '../../review';
import type { Solve } from '../../solve/solve';

/** How long the review waits for practice to say what they know. After that it's told without, and again once that's known. */
const WAIT_MS = 1_500;
const NOTHING_KNOWN: readonly never[] = [];
const NONE_PREFERRED = {};

/**
 * A stored solve, taken apart, and what there is to say about each of its steps. Both are undefined
 * until they're known. `review` is null if its turns are missing, or if it couldn't be reviewed: then `problem` says so,
 * and `retry` reviews it again.
 */
export function useReviewed(id = ''): { solve?: Solve; review?: Review | null; lessons?: readonly Lesson[]; problem: ReviewProblem | null; retry: () => void } {
  const { library, reviews, training } = useApp();
  const solve = library.find(id);
  const [review, setReview] = useState<Review | null>();
  const [lessons, setLessons] = useState<readonly Lesson[]>();
  const [tries, setTries] = useState(0);
  const [waited, setWaited] = useState(false);
  const ready = training.value;
  // Once they've chosen an algorithm, or kept theirs, it isn't suggested any more.
  const preferred = ready ? ready.preferred.value : waited ? NONE_PREFERRED : undefined;
  const knows = ready ? ready.knows.peek() : NOTHING_KNOWN;
  useEffect(() => {
    if (!solve) return;
    let isLatest = true;
    if (tries) setReview(undefined);
    void reviews.of(solve).then((found) => { if (isLatest) setReview(found); });
    return () => { isLatest = false; };
  }, [solve?.id, tries]);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!review || !preferred) return;
    let isLatest = true;
    // Without them the solve can still be played.
    reviews.lessons(review, knows, preferred).then((found) => { if (isLatest) setLessons(found); }, (error) => { console.error(error); if (isLatest) setLessons([]); });
    return () => { isLatest = false; };
  }, [review, ready, preferred]);
  return { solve, review, lessons, problem: review === null ? reviews.problemWith(id) : null, retry: () => setTries(tries + 1) };
}
