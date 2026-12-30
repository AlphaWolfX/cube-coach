import type { Hold } from '../cube/hold';
import { type Earlier, REVIEW_VERSION, type Review } from '../review';
import type { Solve } from '../solve/solve';
import type { Store } from '../storage/store';
import type { ItemId } from '../training';
import type { AskCoach } from './answers';
import type { Preferred } from './coaches';
import type { Lesson } from './lessons';
import type { Library } from './library';

/** What's kept of every review, so that a solve is always told the same way, and the next ones can be compared with it. */
interface Kept extends Earlier { version: number; centre: Hold | null }

/** How many solves before one it's compared with, and how many whole reviews stay in memory. */
const EARLIER = 12;
const IN_MEMORY = 20;

export interface ReviewsOptions {
  ask: AskCoach;
  library: Library;
  store: Pick<Store, 'setting' | 'set'>;
  /** Changes whenever the cube may count its tilt from another start. */
  tiltStart: () => number;
  /** The algorithms they use for the last layer, to say what a wrong turn should have been. */
  theirs?: () => readonly string[];
}

/** The one place that reviews stored solves. Each is worked out once, in the background. */
export class Reviews {
  private readonly whole = new Map<string, Promise<Review | null>>();
  private readonly taught = new WeakMap<Review, { for: readonly unknown[]; lessons: Promise<Lesson[]> }>();
  private readonly kept = new Map<string, Promise<Kept | null>>();
  /** How the cube was centred for solves that have to be reviewed again. Only what came before them could tell. */
  private readonly centres = new Map<string, Hold>();
  /** How the cube was centred, as the last solve that showed it says. */
  private centre: { hold: Hold; since: number } | null = null;

  constructor(private readonly options: ReviewsOptions) {}

  /** Null if its turns weren't recorded. */
  of(solve: Solve): Promise<Review | null> {
    const known = this.whole.get(solve.id);
    if (known) return known;
    const review = this.look(solve).catch((error) => {
      console.error(error);
      this.whole.delete(solve.id);
      return null;
    });
    this.whole.set(solve.id, review);
    for (const id of [...this.whole.keys()].slice(0, -IN_MEMORY)) this.whole.delete(id);
    return review;
  }

  /** What a teacher would say about each of its steps: see `lessonsOf`. */
  lessons(review: Review, knows: readonly ItemId[], preferred: Preferred): Promise<Lesson[]> {
    let taught = this.taught.get(review);
    if (taught?.for[0] !== knows || taught.for[1] !== preferred) {
      this.taught.set(review, taught = { for: [knows, preferred], lessons: this.options.ask('lessonsOf', review, knows, preferred) });
    }
    return taught.lessons;
  }

  /** The same as `of`, for a solve that has only just ended: until the cube is centred again, an earlier one may show how it was held. */
  async justNow(solve: Solve): Promise<Review | null> {
    const since = this.options.tiltStart();
    const review = this.look(solve, this.centre?.since === since ? this.centre.hold : null);
    this.whole.set(solve.id, review.catch(() => null));
    const centre = (await review)?.holds.centre;
    if (centre) this.centre = { hold: centre, since };
    return review;
  }

  /** Reviews the latest solves, so that the next one needn't wait for them. */
  async warmUp(): Promise<void> { await this.before(null); }

  private async look(solve: Solve, centre: Hold | null = null): Promise<Review | null> {
    const { ask, library } = this.options;
    const [recording, before, kept] = await Promise.all([library.recording(solve.id), this.before(solve), this.read(solve)]);
    if (!recording) return null;
    const review = await ask('reviewSolve', solve, recording, before, kept?.centre ?? this.centres.get(solve.id) ?? centre, this.options.theirs?.() ?? []);
    if (!review) return null;
    if (kept) return { ...review, takeaway: kept.takeaway, findings: kept.findings };
    this.keep(solve, review);
    return review;
  }

  /** What's kept of the solves before this one, or of the latest, newest first. */
  private async before(solve: Solve | null): Promise<Earlier[]> {
    const solves = this.options.library.current.peek().filter(({ at, complete }) => complete && (!solve || at < solve.at)).slice(0, EARLIER);
    const found: Earlier[] = [];
    // Oldest first, because each is compared with those before it.
    for (const one of solves.toReversed()) {
      const earlier = await (this.read(one).then((kept) => kept ?? this.work(one, found)));
      if (earlier) found.unshift(earlier);
    }
    return found;
  }

  private read(solve: Solve): Promise<Kept | null> {
    let kept = this.kept.get(solve.id);
    if (!kept) {
      kept = this.options.store.setting<Kept>(keyOf(solve)).then((saved) => {
        if (saved?.version === REVIEW_VERSION) return saved;
        if (saved?.centre) this.centres.set(solve.id, saved.centre);
        return null;
      }, () => null);
      this.kept.set(solve.id, kept);
    }
    return kept;
  }

  private async work(solve: Solve, before: readonly Earlier[]): Promise<Kept | null> {
    const recording = await this.options.library.recording(solve.id);
    const review = recording && await this.options.ask('reviewSolve', solve, recording, before, this.centres.get(solve.id) ?? null, this.options.theirs?.() ?? []);
    return review && this.keep(solve, review);
  }

  private keep(solve: Solve, { time, finished, takeaway, findings, holds }: Review): Kept {
    const kept: Kept = { version: REVIEW_VERSION, time, finished, takeaway, findings, centre: holds.centre };
    this.kept.set(solve.id, Promise.resolve(kept));
    this.options.store.set(keyOf(solve), kept).catch(console.error);
    return kept;
  }
}

const keyOf = ({ id }: Solve) => `review-${id}`;
