import { describe, expect, it } from 'vitest';
import { type SolveSteps, type Track, currentStep, fractionAt, pacePoint, place, pointAt, shares, slowest, stepAt, stepName, stepStart } from '../src/ui/steps';
import { ticks } from '../src/ui/TrendChart';

const KINDS = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'] as const;
const USUAL = [8, 7, 7, 6, 6, 8, 8].map((s) => s * 1_000);
const data = (status: SolveSteps['status'], times: number[], elapsed: number): SolveSteps => ({
  status, elapsed: () => elapsed, steps: KINDS.map((kind, i) => ({ kind, usual: USUAL[i], time: times[i] ?? null })),
});
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const BAR: Track = { size: 345, thickness: 6, gap: 6, pairGap: 2.5, closed: false };
const RING: Track = { size: 1_168, thickness: 5, gap: 10, pairGap: 5, closed: true };

describe('how the steps share the ring', () => {
  it('is the solver’s own pace before a solve', () => {
    const { lengths, filled } = shares(data('ready', [], 0));
    expect(sum(lengths)).toBeCloseTo(1);
    expect(lengths[0]).toBeCloseTo(8 / 50);
    expect(sum(filled)).toBe(0);
  });

  it('leaves the end open when ahead, by exactly the time won', () => {
    const { lengths, filled } = shares(data('solving', [5_000, 6_000], 12_000));
    expect(sum(lengths)).toBeCloseTo((50 - 3 - 1) / 50);
    expect(filled[2]).toBeCloseTo(1 / 50);
  });

  it('is filled completely, and no more, when behind', () => {
    // The first pair has taken 12 seconds instead of 7.
    const { lengths, filled } = shares(data('solving', [8_000], 20_000));
    expect(sum(lengths)).toBeCloseTo(1);
    expect(filled[1]).toBeCloseTo(12 / 55);
  });

  it('never jumps while a step runs past its usual time', () => {
    const before = shares(data('solving', [8_000], 14_999)).lengths;
    const after = shares(data('solving', [8_000], 15_001)).lengths;
    before.forEach((length, i) => expect(Math.abs(length - after[i])).toBeLessThan(1e-4));
  });

  it('shows the true split afterwards, over the whole length when looking back', () => {
    const times = [7_000, 6_000, 0, 9_000, 5_000, 0, 8_000];
    const own = shares(data('done', times, 35_000), 'own');
    expect(own.lengths).toEqual(times.map((time) => time / 35_000));
    expect(own.filled).toEqual(own.lengths);
    expect(sum(shares(data('done', times, 35_000)).lengths)).toBeCloseTo(35 / 50);
  });

  it('keeps what wasn’t reached empty after giving up', () => {
    const given = data('stopped', [8_000, 7_000], 18_000);
    expect(currentStep(given)).toBe(2);
    expect(shares(given).filled.map((share) => Math.round(share * 50))).toEqual([8, 7, 3, 0, 0, 0, 0]);
    expect(sum(shares(given, 'own').lengths.slice(0, 3))).toBeLessThan(1);
  });
});

describe('laying the steps along a line', () => {
  for (const [name, track] of Object.entries({ BAR, RING })) {
    it(`fills the ${name.toLowerCase()} exactly and never overlaps, even with skipped steps`, () => {
      const spans = place(KINDS, shares(data('done', [9_000, 6_000, 0, 9_000, 5_000, 0, 30_000], 59_000)), track);
      const half = track.thickness / 2;
      expect(spans[0].from - half).toBeCloseTo(track.closed ? track.gap / 2 : 0);
      expect(spans[6].to + half).toBeCloseTo(track.size - (track.closed ? track.gap / 2 : 0));
      spans.slice(1).forEach(({ from }, i) => {
        const clear = i >= 1 && i <= 3 ? track.pairGap : track.gap;
        expect(from - half - (spans[i].to + half)).toBeCloseTo(clear);
      });
      expect(spans[2].to).toBe(spans[2].from);
    });
  }

  it('finds the same moment again from its place on the line', () => {
    const parts = shares(data('done', [7_000, 6_000, 0, 9_000, 5_000, 4_000, 8_000], 39_000), 'own');
    const spans = place(KINDS, parts, BAR);
    for (const moment of [0, 0.1, 0.33, 0.6, 0.99, 1]) {
      expect(fractionAt(pointAt(moment, parts.lengths, spans), parts.lengths, spans)).toBeCloseTo(moment);
    }
    expect(fractionAt(-20, parts.lengths, spans)).toBe(0);
    expect(fractionAt(900, parts.lengths, spans)).toBeCloseTo(1);
  });

  it('marks where the usual pace would be: ahead of what’s filled when behind, behind it when ahead', () => {
    const head = (solve: SolveSteps) => {
      const spans = place(KINDS, shares(solve), BAR);
      return [spans[currentStep(solve)].fill, pacePoint(solve, spans, solve.elapsed())];
    };
    const [slow, usual] = head(data('solving', [8_000], 20_000));
    expect(usual).toBeGreaterThan(slow + 5);
    const [fast, before] = head(data('solving', [5_000, 5_000], 11_000));
    expect(before).toBeLessThan(fast - 5);
    const [same, pace] = head(data('solving', [8_000], 11_000));
    expect(pace).toBeCloseTo(same);
    // Long past the usual total it stays at the end.
    const late = data('solving', [30_000], 90_000);
    const spans = place(KINDS, shares(late), BAR);
    expect(pacePoint(late, spans, 90_000)).toBe(spans[6].to);
  });

  it('knows which of the four steps cost the most', () => {
    expect(slowest(data('done', [7_000, 8_000, 8_000, 7_000, 7_000, 9_000, 8_000], 0).steps)).toBe('f2l');
    expect(slowest(data('done', [9_000, 7_000, 7_000, 6_000, 6_000, 11_000, 8_000], 0).steps)).toBe('oll');
    expect(slowest(data('done', USUAL, 0).steps)).toBeNull();
  });

  it('knows which step a moment belongs to', () => {
    const solve = data('done', [7_000, 6_000, 0, 9_000, 5_000, 0, 8_000], 35_000);
    expect(stepAt(solve, 0)).toBe(0);
    expect(stepAt(solve, 13_000)).toBe(3);
    expect(stepAt(solve, 99_000)).toBe(6);
    expect(stepStart(solve, 3)).toBe(13_000);
    expect(stepName(solve.steps, 3)).toBe('Pair 3');
    expect(stepName(solve.steps, 6)).toBe('PLL');
  });
});

describe('the scale of a chart', () => {
  it('uses a few round numbers that cover everything', () => {
    for (const [low, high] of [[41_300, 58_900], [44_000, 47_500], [9_800, 61_000], [30_000, 30_000]]) {
      const marks = ticks(low, high);
      expect(marks[0]).toBeLessThanOrEqual(low);
      expect(marks[marks.length - 1]).toBeGreaterThanOrEqual(high);
      expect(marks.length).toBeLessThanOrEqual(6);
    }
    expect(ticks(41_300, 58_900)).toEqual([40_000, 50_000, 60_000]);
  });
});
