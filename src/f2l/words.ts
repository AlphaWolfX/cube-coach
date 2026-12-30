/**
 * Everything the pair coach can say about a step, in one place. `side` is the colour of
 * the side to turn, `slot` the colours of a slot. The cube lights up the two pieces, so
 * they're just "the corner" and "the edge", and "they" is both. "Open orange" means turn
 * the orange side so the slot comes up. `set` is true when the step starts with a turn of
 * the top that moves only the other piece.
 */
export type Piece = 'corner' | 'edge';
export const other = (piece: Piece): Piece => (piece === 'corner' ? 'edge' : 'corner');

const TURNED = { corner: 'twisted', edge: 'flipped' };
const andLift = (piece: Piece, set: boolean, rest: string, alone: string): string =>
  (set ? `Turn the ${other(piece)} into place, then lift ${rest}.` : alone);

export const say = {
  // Hide or separate.
  liftBoth: (slot: string) => `Both are in the ${slot} slot: lift them out.`,
  /** Both are in their own slot, and `wrong` is what's keeping them from being solved. */
  liftWrong: (wrong: Piece | null) => (wrong ? `The ${wrong} is ${TURNED[wrong]}: lift both out to fix it.`
    : 'The corner’s twisted and the edge is flipped: lift both out.'),
  liftBlock: (slot: string) => `They’re already together in the ${slot} slot: lift them out as one.`,
  liftFrom: (piece: Piece, slot: string, set: boolean) =>
    andLift(piece, set, `the ${piece} out of the ${slot} slot`, `The ${piece}’s in the ${slot} slot: lift it out.`),
  liftAlone: (piece: Piece, set: boolean) =>
    andLift(piece, set, `the ${piece} back out`, `The ${piece} went in without the ${other(piece)}: lift it back out.`),
  liftTurned: (piece: Piece, set: boolean) =>
    andLift(piece, set, `out the ${TURNED[piece]} ${piece}`, `The ${piece}’s in its slot, but ${TURNED[piece]}: lift it out.`),
  liftPast: (piece: Piece, side: string, set: boolean) => (set
    ? `${piece === 'corner' ? 'Edge' : 'Corner'} to the ${side} side: it ducks down as the ${piece} comes up.`
    : `Lift the ${piece} out while the ${other(piece)} ducks down.`),
  tip: (side: string, lined: boolean) => (lined
    ? `White can’t go in facing up. Bring it round so ${side} tips it sideways.`
    : `White can’t go in facing up: turning ${side} tips it to the side.`),
  tipAndLift: (side: string, set: boolean) => (set
    ? `Turn the corner into place: opening ${side} lifts the edge and tips white sideways.`
    : `Turning ${side} lifts the edge out and tips white to the side.`),
  clash: (down: Piece, sees: 'white' | 'one' | 'none') => (sees === 'white'
    ? `White’s up, so they don’t match yet: tuck the ${down} down to part them.`
    : `${sees === 'one' ? 'Only one colour matches' : 'They touch but clash'}: tuck the ${down} down while the ${other(down)} moves away.`),
  tuck: (down: Piece) => `Tuck the ${down} down, so the next top turn moves only the ${other(down)}.`,
  swingFirst: () => 'Swing the corner round first, so it’s right when the edge comes out.',

  // Putting one in for a while, and getting it back.
  parkWhite: () => 'Drop the corner in for now, so white comes back out sideways.',
  parkFlip: () => 'Drop the edge in for now: it comes back out turned over.',
  park: (piece: Piece) => `Drop the ${piece} in for now: the next top turn moves only the ${other(piece)}.`,
  liftBack: (piece: Piece) => `Now lift the ${piece} back out.`,

  // Two slots at once.
  keepOpen: (side: string, piece: Piece) => `Open ${side} and keep it open: the ${piece} comes up.`,
  alsoOut: (piece: Piece) => `Now lift the ${piece} out too, then close.`,
  alsoMeet: (piece: Piece, closing: boolean) => `Now lift the ${piece} out to meet it${closing ? ', then close' : ''}.`,
  alsoTogether: (piece: Piece, closing: boolean) =>
    `Turn the ${other(piece)} to its ${piece}, then lift them out together${closing ? ' and close' : ''}.`,
  alsoClose: (piece: Piece, side: string) => `Now lift the ${piece} out: closing ${side} brings them together.`,
  justClose: () => 'They’re already over the gap: just close.',

  // Pair up.
  liftToEdge: (side: string) => `Opening ${side} lifts the corner straight to its edge.`,
  liftToEdgeFrom: (side: string, slot: string) => `The corner’s in the ${slot} slot: opening ${side} lifts it to its edge.`,
  tipToEdge: (side: string) => `White’s facing up: opening ${side} tips the corner and lifts its edge to it.`,
  tipBlock: (side: string) => `They match, but white’s facing up: opening ${side} tips them over together.`,
  slideAway: () => 'Slide them away, so closing doesn’t take them back down.',
  rise: (piece: Piece) => `The ${other(piece)} slides over; closing lifts the ${piece} to meet it.`,
  slideOver: () => 'The corner slides over its edge; closing lifts them together.',
  swing: () => 'Closing swings the corner round to its edge.',
  /** The most useful sentence there is: it holds for every last opening. */
  rule: (side: string) => `Corner above its slot. The edge shows ${side}, so opening ${side} swings them together.`,

  // Insert.
  clear: (side: string) => `They match. Move them clear, so opening ${side} doesn’t drag them along.`,
  straightIn: (side: string, towardsYou: boolean) => `They match: just open ${side}${towardsYou ? ' towards you' : ''}.`,
  close: () => 'Slide them into the gap and close.',

  /** `side` was at the back, and it's the one the turns need. */
  rotate: (side: string, now: 'R' | 'L' | 'F') =>
    `Turn the cube so ${side} is ${{ R: 'on your right', L: 'on your left', F: 'in front' }[now]}, where it opens easily.`,
};
