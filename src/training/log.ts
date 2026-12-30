import { type Spot, median } from './targets';
import { type Attempt, type ItemId, type Kind, type Notes, kindOf } from './types';

export type Part = 'review' | 'weak' | 'new' | 'free';

/** One block of practice, kept as one note: what it was for, and every go. */
export interface PracticeSet { part: Part; spot?: Spot; attempts: Attempt[] }

const KIND = 'practice';
/** A longer gap between two goes was a break. */
const BREAK_MS = 90_000;
const ENOUGH = 5;

/** Every go at everything, on top of the store. */
export class PracticeLog {
  private constructor(private readonly notes: Notes, private readonly sets: PracticeSet[]) {}

  static async open(notes: Notes): Promise<PracticeLog> {
    return new PracticeLog(notes, (await notes.notes<PracticeSet>(KIND)).map(({ data }) => data));
  }

  /** Starts a block. The function it returns saves one more go, and settles when it's stored. */
  begin(part: Part, spot?: Spot): (attempt: Attempt) => Promise<void> {
    const set: PracticeSet = { part, ...(spot && { spot }), attempts: [] };
    const id = crypto.randomUUID();
    let saving: Promise<unknown> = Promise.resolve();
    return (attempt) => {
      if (!set.attempts.length) this.sets.push(set);
      set.attempts.push(attempt);
      const copy = structuredClone(set);
      // One at a time, so an older copy can never land last.
      const save = saving.then(() => this.notes.saveNote(KIND, copy, id));
      saving = save.catch(() => {});
      return save.then(() => {});
    };
  }

  /** Oldest first. */
  get attempts(): Attempt[] { return this.sets.flatMap(({ attempts }) => attempts); }

  /** What was worked on as a weak spot, and when, oldest first. */
  get spots(): { spot: Spot; at: string }[] {
    return this.sets.flatMap(({ spot, attempts }) => (spot && attempts.length ? [{ spot, at: attempts[0].at }] : []));
  }

  /** Usual seconds from one go to the next, set-up included. Null until it's known. */
  secondsPerGo(what: Kind | ItemId): number | null {
    const gaps = this.sets.flatMap(({ attempts }) => attempts.slice(1).flatMap((go, i) => {
      const gap = Date.parse(go.at) - Date.parse(attempts[i].at);
      return (go.item === what || kindOf(go.item) === what) && gap > 0 && gap < BREAK_MS ? [gap / 1000] : [];
    }));
    return gaps.length >= ENOUGH ? median(gaps.slice(-50)) : null;
  }
}
