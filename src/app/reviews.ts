import { Unanswered } from '../background';
import type { Hold } from '../cube/hold';
import { type Earlier, REVIEW_VERSION, type Review } from '../review';
import type { Recording, Solve } from '../solve/solve';
import type { Store } from '../storage/store';
import type { ItemId } from '../training';
import type { AskCoach } from './answers';
import type { Health } from './health';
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
  /** Told about a solve that's there and couldn't be reviewed, and about anything else that went wrong. */
  health?: Pick<Health, 'reviewFailed' | 'note'>;
}

/** Why a solve has no review: reviewing it broke, or nothing answered, which may be different the next time. */
export type ReviewProblem = 'broken' | 'unanswered';

/** The one place that reviews stored solves. Each is worked out once, in the background. */
export class Reviews {
  private readonly whole = new Map<string, Promise<Review | null>>();
  private readonly taught = new WeakMap<Review, { for: readonly unknown[]; lessons: Promise<Lesson[]> }>();
  private readonly kept = new Map<string, Promise<Kept | null>>();
  /** What a version before this one kept. Good enough to compare with until this version has reviewed them again. */
  private readonly stale = new Map<string, Earlier>();
  private readonly problems = new Map<string, ReviewProblem>();
  private readonly works = new Map<string, Promise<Kept | null>>();
  /** How many are being worked out right now. */
  private working = 0;
  /** How the cube was centred for solves that have to be reviewed again. Only what came before them could tell. */
  private readonly centres = new Map<string, Hold>();
  /** How the cube was centred, as the last solve that showed it says. */
  private centre: { hold: Hold; since: number } | null = null;

  constructor(private readonly options: ReviewsOptions) {}

  /** Something is being reviewed, and what's kept of it is about to be written. */
  get isWorking(): boolean { return this.working > 0; }

  /** Why `of` gave null for this solve, unless that's because its turns weren't recorded. */
  problemWith(id: string): ReviewProblem | null { return this.problems.get(id) ?? null; }

  /** Null if its turns weren't recorded, or if it couldn't be reviewed: then `problemWith` says so. */
  of(solve: Solve): Promise<Review | null> {
    const known = this.whole.get(solve.id);
    if (known) return known;
    this.problems.delete(solve.id);
    const review = this.busy(this.soon(solve)).catch((error: unknown) => {
      console.error(error);
      this.failed(solve, error);
      this.whole.delete(solve.id);
      return null;
    });
    this.whole.set(solve.id, review);
    for (const id of [...this.whole.keys()].slice(0, -IN_MEMORY)) this.whole.delete(id);
    return review;
  }

  private failed(solve: Solve, error: unknown): void {
    const isSilent = error instanceof Unanswered;
    this.problems.set(solve.id, isSilent ? 'unanswered' : 'broken');
    if (isSilent) this.options.health?.note(error);
    else this.options.health?.reviewFailed(error);
  }

  private async busy<T>(work: Promise<T>): Promise<T> {
    this.working++;
    try { return await work; } finally { this.working--; }
  }

  /**
   * The review to show now. After a version with other rules, the solves before this one are still as the last version
   * told them: rather than wait for a dozen reviews, this one is compared with those, and done properly behind it for the next time.
   */
  private async soon(solve: Solve): Promise<Review | null> {
    const earlier = this.earlier(solve);
    const kept = await Promise.all(earlier.map((one) => this.read(one)));
    if (kept.every(Boolean) || !earlier.some(({ id }) => this.stale.has(id))) return this.look(solve);
    let quick: Review | null | undefined;
    try {
      quick = await this.quick(solve, earlier.flatMap((one, i) => kept[i] ?? this.stale.get(one.id) ?? []));
    } catch (error) {
      // What an older version kept may not be what this one can read. Then it has to be done properly.
      if (error instanceof Unanswered) throw error;
    }
    if (quick === undefined) return this.look(solve);
    void this.busy(this.look(solve)).then((review) => { if (this.whole.has(solve.id)) this.whole.set(solve.id, Promise.resolve(review)); }, console.error);
    return quick;
  }

  private async quick(solve: Solve, before: readonly Earlier[]): Promise<Review | null> {
    const [recording, own] = await Promise.all([this.recording(solve), this.read(solve)]);
    if (!recording) return null;
    const review = await this.options.ask('reviewSolve', solve, recording, before, own?.centre ?? this.centres.get(solve.id) ?? null, this.options.theirs?.() ?? []);
    return review && own ? { ...review, takeaway: own.takeaway, findings: own.findings } : review;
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
  async warmUp(): Promise<void> { await this.busy(this.before(null)); }

  private async look(solve: Solve, centre: Hold | null = null): Promise<Review | null> {
    const { ask, library } = this.options;
    const [recording, before, kept] = await Promise.all([this.recording(solve), this.before(solve), this.read(solve)]);
    if (!recording) return null;
    const review = await ask('reviewSolve', solve, recording, before, kept?.centre ?? this.centres.get(solve.id) ?? centre, this.options.theirs?.() ?? []);
    if (!review) return null;
    if (kept) return { ...review, takeaway: kept.takeaway, findings: kept.findings };
    this.keep(solve, review);
    return review;
  }

  /** Its turns. If they can't be read, that's the storage and not the solve: it may be different the next time. */
  private recording(solve: Solve): Promise<Recording | null> {
    return this.options.library.recording(solve.id).catch((error: unknown) => {
      throw new Unanswered(error instanceof Error ? error.message : String(error));
    });
  }

  /** The solves one is compared with: those before it, or the latest. Newest first. */
  private earlier(solve: Solve | null): Solve[] {
    return this.options.library.current.peek().filter(({ at, complete }) => complete && (!solve || at < solve.at)).slice(0, EARLIER);
  }

  /** What's kept of the solves before this one, or of the latest, newest first. */
  private async before(solve: Solve | null): Promise<Earlier[]> {
    const found: Earlier[] = [];
    // Oldest first, because each is compared with those before it.
    for (const one of this.earlier(solve).toReversed()) {
      const earlier = await this.read(one) ?? await this.work(one, found).catch((error: unknown) => {
        // Nothing answers: the next one wouldn't either. Anything else is this solve's own trouble, and the rest go on without it.
        if (error instanceof Unanswered) throw error;
        console.error(error);
        this.failed(one, error);
        return null;
      });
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
        if (isEarlier(saved)) this.stale.set(solve.id, saved);
        return null;
      }, () => null);
      this.kept.set(solve.id, kept);
    }
    return kept;
  }

  /** Reviews one of the earlier solves anew. Once at a time for each, whoever asks. */
  private work(solve: Solve, before: readonly Earlier[]): Promise<Kept | null> {
    let work = this.works.get(solve.id);
    if (!work) {
      work = (async () => {
        const recording = await this.recording(solve);
        const review = recording && await this.options.ask('reviewSolve', solve, recording, before, this.centres.get(solve.id) ?? null, this.options.theirs?.() ?? []);
        return review && this.keep(solve, review);
      })().finally(() => this.works.delete(solve.id));
      this.works.set(solve.id, work);
    }
    return work;
  }

  private keep(solve: Solve, { time, finished, takeaway, findings, holds }: Review): Kept {
    const kept: Kept = { version: REVIEW_VERSION, time, finished, takeaway, findings, centre: holds.centre };
    this.kept.set(solve.id, Promise.resolve(kept));
    this.stale.delete(solve.id);
    this.problems.delete(solve.id);
    this.options.store.set(keyOf(solve), kept).catch(console.error);
    return kept;
  }
}

const keyOf = ({ id }: Solve) => `review-${id}`;

/** Whether what another version kept still reads as a review to compare with. */
function isEarlier(saved: unknown): saved is Earlier {
  if (!saved || typeof saved !== 'object') return false;
  const { time, finished, findings } = saved as Partial<Earlier>;
  return typeof time === 'number' && typeof finished === 'boolean' && Array.isArray(findings);
}
