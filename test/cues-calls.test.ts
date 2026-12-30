import { describe, expect, it } from 'vitest';
import { InspectionCalls } from '../src/cues/calls';
import { INSPECTION_MS } from '../src/solve/flow';

describe('inspection', () => {
  const calls = (spent: (number | null)[]) => {
    const countdown = new InspectionCalls();
    return spent.map((ms) => countdown.next(ms === null ? null : INSPECTION_MS - ms));
  };

  it('is called once at 8 and once at 12 seconds', () => {
    const frames = Array.from({ length: 1_000 }, (_, i) => i * 16.7);
    const heard = calls(frames).flatMap((call, i) => (call ? [[call, Math.round(frames[i] / 100) / 10]] : []));
    expect(heard).toEqual([['8 seconds.', 8], ['12 seconds.', 12]]);
  });

  it('is never called late, or without a countdown', () => {
    expect(calls([7_000, 9_500, 11_900, 14_000])).toEqual([null, null, null, null]);
    expect(calls([null, 8_100, null, 12_010])).toEqual([null, null, null, null]);
    expect(calls([7_900, null, 0, 8_050])).toEqual([null, null, null, '8 seconds.']);
  });
});
