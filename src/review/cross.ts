import { EDGE_SLOTS, FACES, SOLVED, type Turn, applyTurn } from '../cube/state';

const TURNS: readonly Turn[] = FACES.flatMap((face) => ([1, 2, 3] as const).map((quarters) => ({ face, quarters })));
const STICKERS = EDGE_SLOTS.flat();
/** The other sticker of the same edge. */
const other = (sticker: number) => EDGE_SLOTS.find((edge) => edge.includes(sticker))!.find((one) => one !== sticker)!;
const SIDES = ['R', 'F', 'L', 'B'] as const;

/** Where the white sticker of each of the four white edges is, as one number. */
function keyOf(state: string): number {
  return SIDES.reduce((key, side) => key * 24 + STICKERS.findIndex((i) => state[i] === 'U' && state[other(i)] === side), 0);
}

let known: Uint8Array | null = null;

/** Spreads out from the finished cross, one turn at a time. Takes a few hundredths of a second, once. */
function spread(): Uint8Array {
  const marked = String.fromCharCode(...SOLVED.split('').map((_, i) => 256 + i));
  const moves = TURNS.map((turn) => {
    const turned = applyTurn(marked, turn);
    return STICKERS.map((sticker) => STICKERS.findIndex((i) => turned.charCodeAt(i) === 256 + sticker));
  });
  const far = new Uint8Array(24 ** 4).fill(255);
  let front = [keyOf(SOLVED)];
  far[front[0]] = 0;
  for (let distance = 1; front.length; distance++) {
    const next: number[] = [];
    for (const at of front) {
      const [a, b, c, d] = [Math.floor(at / 13_824), Math.floor(at / 576) % 24, Math.floor(at / 24) % 24, at % 24];
      for (const to of moves) {
        const key = ((to[a] * 24 + to[b]) * 24 + to[c]) * 24 + to[d];
        if (far[key] === 255) { far[key] = distance; next.push(key); }
      }
    }
    front = next;
  }
  return far;
}

/** The fewest turns that finish the white cross on this cube, a half turn counting as one. 8 at most. */
export const crossDistance = (state: string): number => (known ??= spread())[keyOf(state)];
