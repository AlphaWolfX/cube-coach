import { describe, expect, it } from 'vitest';
import { readSpeed, shareOf, speedAfter, speedAt } from '../src/ui/SpeedControl';

const ALL = Array.from({ length: 20 }, (_, i) => (i + 1) / 10);

describe('the speed slider', () => {
  it('goes from a tenth to twice as fast, in tenths', () => {
    expect([...new Set(Array.from({ length: 401 }, (_, i) => speedAt(i / 400)))]).toEqual(ALL);
    expect([speedAt(-1), speedAt(3)]).toEqual([0.1, 2]);
    for (const speed of ALL) expect(speedAt(shareOf(speed))).toBe(speed);
  });

  it('goes a tenth at a time by keyboard, and stops at the ends', () => {
    let speed = 0.1;
    for (const next of ALL.slice(1)) expect(speed = speedAfter(speed, 'ArrowRight')!).toBe(next);
    expect(speedAfter(speed, 'ArrowRight')).toBe(2);
    expect([speedAfter(0.3, 'PageDown'), speedAfter(1.2, 'Home'), speedAfter(1.2, 'End'), speedAfter(1, 'Tab')]).toEqual([0.1, 0.1, 2, null]);
  });

  it('only believes a kept speed that is one', () => {
    expect([0.5, 7, 0, -1, NaN, 'fast', null].map(readSpeed)).toEqual([0.5, 2, 1, 1, 1, 1, 1]);
  });
});
