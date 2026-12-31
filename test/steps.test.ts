import { describe, expect, it } from 'vitest';
import { TRACK } from '../src/ui/StepRing';
import { stepBack } from '../src/ui/CubeStage';
import {
  type Box, GROUP_NAMES, PORTIONS, type SolveSteps, type StepGroup, type Track, currentStep, fractionAt, groupTime, middleOf, pacePoint, place, pointAt, reached, shares, slowest,
  standAround, stepAt, stepName, stepStart, worstMistake,
} from '../src/ui/steps';

const KINDS = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'] as const;
const USUAL = [8, 7, 7, 6, 6, 8, 8].map((s) => s * 1_000);
const data = (status: SolveSteps['status'], times: number[], elapsed: number): SolveSteps => ({
  status, elapsed: () => elapsed, steps: KINDS.map((kind, i) => ({ kind, usual: USUAL[i], time: times[i] ?? null })),
});
/** The same with a mistake in this place, among the times as well. */
const slipped = (status: SolveSteps['status'], times: number[], elapsed: number, place: number): SolveSteps => ({
  status, elapsed: () => elapsed, steps: KINDS.toSpliced(place, 0, 'mistake' as never).map((kind, i) => ({ kind, usual: kind === 'mistake' as never ? 0 : USUAL[i > place ? i - 1 : i], time: times[i] ?? null })),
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

  it('is whole when ahead too: every part gets more room', () => {
    const { lengths, filled } = shares(data('solving', [5_000, 6_000], 12_000));
    expect(sum(lengths)).toBeCloseTo(1);
    expect(filled[2]).toBeCloseTo(1 / 46);
    // Way ahead, with only the last step left.
    expect(sum(shares(data('solving', [1_000, 2_000, 2_000, 2_000, 2_000, 1_000], 11_000)).lengths)).toBeCloseTo(1);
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
    // Given up in the second pair.
    const cut = data('stopped', [5_000, 6_000], 15_000);
    expect([4_999, 10_999, 11_000, 15_000].map((ms) => stepAt(cut, ms))).toEqual([0, 1, 2, 2]);
    expect(stepStart(solve, 3)).toBe(13_000);
    expect(stepName(solve.steps, 3)).toBe('Pair 3');
    expect(stepName(solve.steps, 6)).toBe('PLL');
  });
});

describe('the bar of a review, where every step has its name under it', () => {
  const done = data('done', [9_000, 600, 0, 14_000, 5_000, 3_000, 9_000], 40_600);

  it('gives every step the room its name needs, whatever it took', () => {
    const spans = place(KINDS, shares(done, 'named'), BAR);
    const widths = spans.map(({ from, to }) => to - from);
    // A pair of half a second, one that was skipped and one of fourteen seconds are as wide as each other.
    expect(widths[1]).toBeCloseTo(widths[2]);
    expect(widths[1]).toBeCloseTo(widths[3]);
    expect(widths[0]).toBeGreaterThan(widths[1]);
    // Wide enough for a finger's worth of name: "4" and "OLL" both.
    for (const wide of widths) expect(wide + BAR.thickness).toBeGreaterThan(30);
    expect(spans[6].to + BAR.thickness / 2).toBeCloseTo(BAR.size);
    for (const { from, to, fill } of spans) expect(fill).toBeCloseTo(to), expect(to).toBeGreaterThan(from);
  });

  it('still stands for the time that passed: the knob is halfway along a step halfway through it, however wide it is', () => {
    const spans = place(KINDS, shares(done, 'named'), BAR);
    const { lengths } = shares(done, 'own');
    const middle = (i: number) => (spans[i].from + spans[i].to) / 2;
    // Halfway through the long pair, and halfway through the short one.
    expect(pointAt((9_600 + 7_000) / 40_600, lengths, spans)).toBeCloseTo(middle(3));
    expect(pointAt((9_000 + 300) / 40_600, lengths, spans)).toBeCloseTo(middle(1));
    // And back: a finger in the middle of PLL is 4.5 s into it.
    expect(fractionAt(middle(6), lengths, spans) * 40_600).toBeCloseTo(31_600 + 4_500);
  });

  it('leaves a step that was never reached empty', () => {
    const stopped = data('done', [9_000, 6_000, 7_000], 22_000);
    const spans = place(KINDS, shares(stopped, 'named'), BAR);
    expect(spans[2].fill).toBeCloseTo(spans[2].to);
    expect(spans[3].fill).toBeCloseTo(spans[3].from);
    expect(spans[3].to).toBeGreaterThan(spans[3].from);
  });
});

describe('the ring once a solve is over', () => {
  const closes = (over: SolveSteps) => {
    const kept = reached(over);
    const spans = place(kept.steps.map(({ kind }) => kind), shares(kept, 'own'), TRACK);
    const last = spans[spans.length - 1];
    // Only the usual gap is left between its end and its start.
    expect(TRACK.size - last.to + spans[0].from).toBeCloseTo(TRACK.gap + TRACK.thickness);
    spans.forEach(({ to, fill }) => expect(fill).toBeCloseTo(to));
    return kept.steps.length;
  };

  it('is a whole circle, faster or slower than usual, with skipped steps too', () => {
    for (const times of [[4, 4, 4, 4, 4, 4, 4], [20, 15, 19, 14, 20, 16, 20], [2, 7, 0, 6, 6, 0, 0]]) {
      const ms = times.map((s) => s * 1_000);
      expect(closes(data('done', ms, sum(ms)))).toBe(7);
    }
  });

  it('is a whole circle of only what was reached after giving up', () => {
    expect(closes(data('stopped', [8_000, 7_000], 18_000))).toBe(3);
    expect(closes(data('stopped', [8_000, 7_000], 15_000))).toBe(2);
    expect(closes(data('stopped', [], 5_000))).toBe(1);
  });

  it('says what each of the four steps took, cut like the clock', () => {
    const steps = data('done', [2_190, 27_000, 26_500, 27_000, 30_000, 4_770, 0], 117_460).steps;
    expect((Object.keys(GROUP_NAMES) as StepGroup[]).map((group) => groupTime(steps, group, 117_460))).toEqual([
      { text: '2.1', spoken: '2.1 seconds' }, { text: '110', spoken: '110 seconds' }, { text: '4.7', spoken: '4.7 seconds' }, { text: 'Skip', spoken: 'skipped' },
    ]);
    const given = reached(data('stopped', [8_000, 7_000], 18_000));
    expect(groupTime(given.steps, 'f2l', 18_000)).toEqual({ text: '10.0', spoken: '10.0 seconds, not finished' });
    expect(groupTime(reached(data('stopped', [8_000, 7_000], 15_000)).steps, 'f2l', 15_000).spoken).toBe('7.0 seconds, not finished');
    expect(groupTime(given.steps, 'pll', 18_000).text).toBeNull();
  });
});

describe('a mistake', () => {
  const solve = slipped('done', [7_000, 8_000, 8_000, 7_000, 7_000, 9_000, 30_000, 8_000], 84_000, 6);

  it('has a time of its own, and is what cost the most', () => {
    expect(PORTIONS.map((group) => groupTime(solve.steps, group, 84_000).text)).toEqual(['7.0', '30.0', '9.0', '8.0', '30.0']);
    expect(slowest(solve.steps)).toBe('mistake');
    expect([worstMistake(solve.steps), worstMistake(data('done', USUAL, 0).steps)]).toEqual([6, -1]);
    expect([stepName(solve.steps, 6), stepName(solve.steps, 7)]).toEqual(['Mistake', 'PLL']);
    expect(sum(shares(solve, 'own').lengths)).toBeCloseTo(1);
    // Where the usual pace would be has nothing to do with it.
    expect(pacePoint(solve, place(solve.steps.map(({ kind }) => kind), shares(solve), RING), 49_000)).toBeGreaterThan(RING.size * 0.9);
  });

  it('that ended the solve isn’t part of the step it was in', () => {
    const { steps } = reached(slipped('stopped', [7_000, 8_000, 8_000], 60_000, 3));
    expect(groupTime(steps, 'f2l', 60_000)).toEqual({ text: '16.0', spoken: '16.0 seconds, not finished' });
    expect(groupTime(steps, 'mistake', 60_000)).toEqual({ text: '37.0', spoken: '37.0 seconds, not finished' });
    expect([worstMistake(steps), steps.length]).toEqual([3, 4]);
  });
});

describe('the times around the ring', () => {
  const CLEAR = 7;
  /** As they are on an iPhone 18 Pro and on a small one: where the stage is, and what's around it. From the corner of the page, below the clock. */
  const PHONES = {
    'iPhone 18 Pro': { half: 193, across: 201, above: 214.6, below: 225, em: 17 },
    'small iPhone': { half: 141, across: 187.5, above: 141, below: 173, em: 17 },
  };
  const LABEL: Box = { width: 38, height: 40 };

  function check(times: number[], phone: typeof PHONES[keyof typeof PHONES], status: 'done' | 'stopped' = 'done', mistake?: number) {
    const { radius, down } = stepBack(phone);
    const solve = reached(mistake === undefined ? data(status, times, sum(times)) : slipped(status, times, sum(times), mistake));
    const spans = place(solve.steps.map(({ kind }) => kind), shares(solve, 'own'), TRACK);
    const groups = PORTIONS.filter((group) => groupTime(solve.steps, group, solve.elapsed()).text !== null);
    const points = groups.map((group) => middleOf(solve.steps, group, spans, TRACK)).sort((a, b) => a - b);
    const spots = standAround(points, groups.map(() => LABEL), radius + CLEAR);
    spots.forEach(({ x, y }, i) => {
      const [left, right, top, bottom] = [x - LABEL.width / 2, x + LABEL.width / 2, y - LABEL.height / 2, y + LABEL.height / 2];
      const nearest = Math.hypot(Math.max(0, left, -right), Math.max(0, top, -bottom));
      expect(nearest).toBeGreaterThan(radius + CLEAR - 0.1);
      expect(Math.max(right, -left)).toBeLessThanOrEqual(phone.across - 2);
      expect(top + down).toBeGreaterThanOrEqual(-phone.above - 1);
      expect(bottom + down).toBeLessThanOrEqual(phone.below + 1);
      // The battery's button. What can be seen of it is smaller, so a point is nothing.
      const corner = { left: phone.across - 16 - 44, bottom: -phone.above + 44 };
      expect(Math.max(corner.left - right, top + down - corner.bottom)).toBeGreaterThan(-1.5);
      spots.slice(i + 1).forEach((other) => {
        expect(Math.max(Math.abs(x - other.x) - LABEL.width, Math.abs(y - other.y) - LABEL.height)).toBeGreaterThan(3);
      });
      // Still beside its own part of the ring, not somebody else's.
      const angle = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
      const off = Math.abs(angle - points[i]);
      expect(Math.min(off, 1 - off)).toBeLessThan(0.1);
    });
  }

  for (const [name, phone] of Object.entries(PHONES)) {
    it(`never touch each other, the ring, the battery or the edge of an ${name}`, () => {
      const parts = [0, 400, 2_000, 8_000, 20_000, 60_000];
      for (const cross of parts) for (const pair of parts) for (const oll of parts) for (const pll of parts) {
        if (cross + pair + oll + pll) check([cross, pair, pair, pair, pair, oll, pll], phone);
      }
      check([8_000, 7_000], phone, 'stopped');
    });

    it(`leave room for a mistake anywhere, on an ${name}`, () => {
      const parts = [400, 4_000, 20_000];
      for (const cross of parts) for (const pair of parts) for (const oll of parts) for (const pll of parts) for (const mistake of [2_000, 12_000, 60_000]) {
        for (const at of [1, 3, 5, 6]) check([cross, pair, pair, pair, pair, oll, pll].toSpliced(at, 0, mistake), phone, 'done', at);
      }
    });

    it(`keep the cube of an ${name} nearly as large as it was`, () => {
      expect(stepBack(phone).radius / phone.half).toBeGreaterThan(0.75);
    });
  }
});
