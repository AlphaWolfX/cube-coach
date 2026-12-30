import { describe, expect, it } from 'vitest';
import { type Attempt, type CaseRecord, type ItemId, isMastered, recordsOf, skillsOf } from '../src/training';
import { CATALOGUE, at, go, learned } from './training-bench';

/** Done in a solve: a second to see it, a fifth of a second for each turn. */
const met = (item: ItemId, day: number, more: Partial<Attempt> = {}): Attempt => {
  const turns = more.turns ?? 10;
  return go(item, day, 0, { source: 'solve', seeMs: 1_000, turnMs: turns * 200, turns, ...more });
};
const wrong = (item: ItemId, day: number) => met(item, day, { ok: false, turnMs: 20_000 });
const days = (count: number, from = 0) => Array.from({ length: count }, (_, i) => from + i);

function records(goes: readonly Attempt[], ...knows: ItemId[]): (item: ItemId) => CaseRecord {
  const said = new Set(knows);
  const all = recordsOf(CATALOGUE, goes, skillsOf(CATALOGUE, goes, 45_000, at(60), said), said, at(60));
  return (item) => all.get(item)!;
}

describe('how a case stands', () => {
  it('is never done until it’s done, and known from then on', () => {
    expect(records([])('pll:T')).toMatchObject({ standing: 'never', times: 0, averageMs: null, against: null });
    expect(records([], 'pll:T')('pll:T')).toMatchObject({ standing: 'known', times: 0 });
    expect(records([met('pll:T', 0)])('pll:T')).toEqual({
      item: 'pll:T', standing: 'known', times: 1, wrong: 0, lately: { wrong: 0, of: 1 }, clean: 1, averageMs: 3_000, seeMs: 1_000, turnMs: 2_000, against: 1,
    });
    // However long it took.
    expect(records([met('pll:T', 0, { seeMs: 15_000, turnMs: 30_000 })])('pll:T').standing).toBe('known');
  });

  it('goes by solves, and by practice only for what never came up in one', () => {
    expect(records([go('pll:T', 0, 0, { ok: false })])('pll:T')).toMatchObject({ standing: 'learning', times: 0, wrong: 0 });
    expect(records(learned('pll:T', 0))('pll:T')).toMatchObject({ standing: 'known', times: 0, averageMs: null });
    // Going wrong in practice doesn't undo a solve.
    expect(records([met('pll:T', 0), go('pll:T', 1, 0, { ok: false }), go('pll:T', 2, 0, { ok: false })])('pll:T')).toMatchObject({ standing: 'known', times: 1, wrong: 0 });
  });

  it('is good or slow from three times on, for as many turns as it has', () => {
    const others = days(20).map((day) => met('pll:Ja', day));
    const slow = (count: number, by: number) => records([...others, ...days(count).map((day) => met('pll:T', day, { seeMs: 1_000 * by, turnMs: 2_000 * by }))])('pll:T');
    expect(slow(2, 3).standing).toBe('known');
    expect(slow(3, 3)).toMatchObject({ standing: 'slow', against: 3 });
    expect(slow(3, 1.2).standing).toBe('good');
    // Twice the turns may take twice the time.
    expect(records([...others, ...days(3).map((day) => met('pll:H', day, { turns: 20 }))])('pll:H')).toMatchObject({ standing: 'good', averageMs: 5_000 });
    // OLLs are compared with OLLs.
    expect(records([...others, ...days(3).map((day) => met('oll:27', day, { turnMs: 6_000 }))])('oll:27').standing).toBe('good');
  });

  it('messes up when it goes wrong twice in the last eight', () => {
    const after = (...turns: boolean[]) => records(turns.map((ok, day) => (ok ? met('pll:T', day) : wrong('pll:T', day))))('pll:T');
    const [right, bad] = [true, false];
    expect(after(right, bad)).toMatchObject({ standing: 'known', wrong: 1 });
    expect(after(right, bad, bad)).toMatchObject({ standing: 'messy', times: 1, wrong: 2, lately: { wrong: 2, of: 3 }, averageMs: 3_000 });
    expect(after(...days(5).map(() => right), bad)).toMatchObject({ standing: 'good', wrong: 1 });
    expect(after(...days(5).map(() => right), bad, bad, bad)).toMatchObject({ standing: 'messy', lately: { wrong: 3, of: 8 } });
    // It's over once it goes right again.
    expect(after(right, bad, bad, ...days(7).map(() => right))).toMatchObject({ standing: 'good', wrong: 2, times: 8 });
  });

  it('counts an algorithm that went wrong, even if it never went right yet', () => {
    const slip = (day: number) => ({ ...wrong('pll:H', day), slip: true });
    // Done some other way, it says nothing about the case.
    expect(records([wrong('pll:H', 0), wrong('pll:H', 1)])('pll:H')).toMatchObject({ times: 0, wrong: 0 });
    expect(records([slip(0)])('pll:H')).toMatchObject({ standing: 'learning', times: 0, wrong: 1 });
    expect(records([slip(0), slip(1)])('pll:H')).toMatchObject({ standing: 'messy', wrong: 2 });
  });

  it('says nothing about knowing a case when the turns were shown', () => {
    expect(records([met('pll:T', 0, { helped: true }), met('pll:T', 1, { helped: true })])('pll:T')).toMatchObject({ times: 0, wrong: 0, averageMs: null });
    expect(records([met('pll:T', 0), met('pll:T', 1, { helped: true })])('pll:T')).toMatchObject({ times: 1, wrong: 0, clean: 1 });
  });

  it('is mastered after ten in a row, until it goes wrong again', () => {
    const right = (count: number, from = 0) => days(count, from).map((day) => met('pll:T', day));
    const clean = (goes: Attempt[]) => { const record = records(goes)('pll:T'); return [record.clean, isMastered(record)]; };
    expect(clean([])).toEqual([0, false]);
    expect(clean(right(9))).toEqual([9, false]);
    expect(clean(right(10))).toEqual([10, true]);
    expect(clean([...right(12), wrong('pll:T', 12)])).toEqual([0, false]);
    expect(clean([...right(12), wrong('pll:T', 12), ...right(3, 13)])).toEqual([3, false]);
    expect(clean([...right(3), wrong('pll:T', 3), ...right(10, 4)])).toEqual([10, true]);
    // Practice doesn't count, either way, and nor does doing the edges first.
    expect(clean([...right(10), go('pll:T', 10, 0, { ok: false })])).toEqual([10, true]);
    expect(clean([...right(9), ...days(5, 9).map((day) => go('pll:T', day))])).toEqual([9, false]);
    expect(clean([...right(10), met('pll:T', 10, { ok: false, split: true })])).toEqual([10, true]);
  });

  it('doesn’t blame a case for being done in two looks before it was known, or an OLL ever', () => {
    expect(records([wrong('pll:T', 0), wrong('pll:T', 1)])('pll:T')).toMatchObject({ standing: 'never', wrong: 0 });
    expect(records([wrong('pll:T', 0), wrong('pll:T', 1), met('pll:T', 2)])('pll:T')).toMatchObject({ standing: 'known', wrong: 0 });
    // If they say they know it, it did go wrong.
    expect(records([wrong('pll:T', 0), wrong('pll:T', 1)], 'pll:T')('pll:T')).toMatchObject({ standing: 'messy', wrong: 2 });
    const split = days(4, 1).map((day) => met('oll:27', day, { ok: false, split: true }));
    expect(records([met('oll:27', 0), ...split])('oll:27')).toMatchObject({ standing: 'known', times: 1, wrong: 0 });
  });

  it('counts an algorithm that was held the wrong way as wrong, not as done', () => {
    const held = [met('pll:T', 1), wrong('pll:T', 1)];
    expect(records([met('pll:T', 0), ...held])('pll:T')).toMatchObject({ times: 1, wrong: 1, clean: 0 });
    // Done over after it went wrong, it was done.
    expect(records([met('pll:T', 0), ...held.toReversed()])('pll:T')).toMatchObject({ times: 2, wrong: 1, clean: 1 });
  });

  it('averages the latest twelve, without the fastest and the slowest', () => {
    const took = (...seconds: number[]) => records(seconds.map((s, day) => met('pll:T', day, { seeMs: 1_000, turnMs: (s - 1) * 1_000 })))('pll:T');
    expect(took(3, 4, 8).averageMs).toBe(5_000);
    expect(took(3, 4, 5, 6, 30)).toMatchObject({ averageMs: 5_000, seeMs: 1_000, turnMs: 4_000, times: 5 });
    expect(took(...days(9).map(() => 20), ...days(12).map(() => 4))).toMatchObject({ averageMs: 4_000, times: 21 });
  });
});
