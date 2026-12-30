import { describe, expect, it } from 'vitest';
import { TurnRow } from '../src/ui/TurnRow';

/** Where each turn stands, from the middle, and which one is large. */
function laidOut(current: number) {
  const { children } = TurnRow({ chunks: [['R', 'U'], ["R'", 'F2']], current }).props as unknown as { children: { props: Record<string, unknown> }[] };
  return { places: children.map(({ props }) => (props.style as Record<string, string>)['--x']), large: children.findIndex(({ props }) => props['data-middle']) };
}

describe('the row of an algorithm', () => {
  it('has a turn in the middle at every moment, also between two', () => {
    expect([-1, 0, 1, 1.5, 3, 3.5, 4].map((current) => laidOut(current).large)).toEqual([0, 0, 1, 1, 3, 3, 3]);
    expect(laidOut(1.5).places).toEqual(laidOut(1).places);
    expect(laidOut(1.5).places[1]).toBe('0px');
  });
});
