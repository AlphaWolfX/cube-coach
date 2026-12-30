import { FACELETS, SOLVED, type Vec, applyTurns } from '../cube/state';
import { GROUP_NAMES, type StepGroup, toast } from '../ui';
import type { Training } from './training';

/** The Train page as it will be, before the coaches are connected. */
export const pretendTraining = (): Training => ({
  minutes: 12,
  start: () => toast('Today’s session'),
  open: (step) => toast(GROUP_NAMES[step]),
  picture: async (step) => drawing(step),
});

const COLOURS: Record<string, string> = { U: '#f2f2f0', R: '#c8262b', F: '#17a34a', D: '#f7d117', L: '#ee7a1c', B: '#1f5fd6' };

/** Yellow up and green in front except for the cross. `shown` says which pieces keep their colour. */
const EXAMPLES: Record<StepGroup, { turns: string; up: 'U' | 'D'; shown: (piece: Vec, face: string) => boolean }> = {
  cross: { turns: '', up: 'U', shown: ([x, y, z]) => y >= 0 && x * z === 0 },
  f2l: { turns: '', up: 'D', shown: ([x, y, z]) => y > -1 && ((x === -1 && z === 1) || (y === 0 && x * z === 0)) },
  oll: { turns: "R U2 R' U' R U' R'", up: 'D', shown: (_, face) => face === 'D' },
  pll: { turns: "L D L' D' L' F L L D' L' D' L D L' F'", up: 'D', shown: ([, y]) => y === -1 },
};

/** A flat drawing that stands in for a small picture of the real cube. */
function drawing(step: StepGroup): string {
  const { turns, up, shown } = EXAMPLES[step];
  const state = applyTurns(SOLVED, turns);
  const flip = up === 'D' ? -1 : 1;
  /** Seen from the right, above and in front. Turned over, the cube's x and y point the other way. */
  const seen = ([x, y, z]: Vec) => [(x * flip) * 15 - z * 15 + 48, (x * flip) * 7.5 + z * 7.5 - y * flip * 17 + 48];
  const tiles = FACELETS.flatMap(({ position, normal }, i) => {
    if (normal[0] * flip + normal[1] * flip + normal[2] < 1) return [];
    const across = [0, 1, 2].filter((axis) => normal[axis] === 0);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      const point = position.map((v, axis) => v + normal[axis] * 0.5);
      point[across[0]] += a * 0.44;
      point[across[1]] += b * 0.44;
      return seen(point as unknown as Vec).map((v) => v.toFixed(1)).join();
    });
    const colour = shown(position, state[i]) ? COLOURS[state[i]] : '#1d1f22';
    return `<path d="M${corners.join('L')}Z" fill="${colour}" stroke="${colour}" stroke-width="1.6" stroke-linejoin="round"/>`;
  });
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${tiles.join('')}</svg>`)}`;
}
