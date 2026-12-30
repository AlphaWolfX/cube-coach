/**
 * Everything the pair coach can say about a step, in one place. `side` is the colour of
 * the side to turn, `slot` the colours of a slot. The cube lights up the two pieces, so
 * they're just "the corner" and "the edge", and "they" is both. "Open orange" means turn
 * the orange side so the slot comes up.
 */
export type Piece = 'corner' | 'edge';
const other = (piece: Piece): Piece => (piece === 'corner' ? 'edge' : 'corner');

export const say = {
  // Hide or separate.
  liftBoth: (slot: string | null) => (slot ? `Both are in the ${slot} slot: lift them out.` : 'Right slot, wrong way round: lift both out.'),
  liftBlock: (slot: string) => `They’re already together in the ${slot} slot: lift them out as one.`,
  liftFrom: (piece: Piece, slot: string) => `The ${piece}’s in the ${slot} slot: lift it out.`,
  liftAlone: (piece: Piece) => `The ${piece} went in without the ${other(piece)}: lift it back out.`,
  liftTurned: (piece: Piece) => `The ${piece}’s in its slot, but ${piece === 'corner' ? 'twisted' : 'flipped'}: lift it out.`,
  liftPast: (piece: Piece) => `Lift the ${piece} out while the ${other(piece)} ducks down.`,
  tip: (side: string) => `White can’t go in facing up: turning ${side} tips it to the side.`,
  tipAndLift: (side: string) => `Turning ${side} lifts the edge out and tips white to the side.`,
  clash: (down: Piece) => `They touch but clash: tuck the ${down} down while the ${other(down)} moves away.`,
  pass: (down: Piece) => `Tuck the ${down} down while the ${other(down)} slides past.`,
  tuck: (down: Piece) => `Tuck the ${down} down, out of the ${other(down)}’s way.`,
  park: (piece: Piece) => `Drop the ${piece} in for now: it comes out the right way round.`,
  swingFirst: () => 'Swing the corner round first, so it’s right when the edge comes out.',

  // Pair up.
  liftToEdge: (side: string) => `Opening ${side} lifts the corner straight to its edge.`,
  liftToEdgeFrom: (side: string, slot: string) => `The corner’s in the ${slot} slot: opening ${side} lifts it to its edge.`,
  tipToEdge: (side: string) => `White’s facing up: opening ${side} tips the corner and lifts its edge to it.`,
  tipBlock: (side: string) => `They match, but white’s facing up: opening ${side} tips them over together.`,
  slideAway: () => 'Slide them away, so closing doesn’t take them back down.',
  rise: (piece: Piece) => `The ${other(piece)} slides over; closing lifts the ${piece} to meet it.`,
  riseAndSwing: () => 'Closing lifts the edge and swings the corner round to it.',
  swing: () => 'Closing swings the corner round to its edge.',
  /** The most useful sentence there is: it holds for every last insert. */
  rule: (side: string, towardsYou: boolean) =>
    `The edge shows ${side} on its side, so open ${side}${towardsYou ? ' towards you' : ': the corner swings over'}.`,

  // Insert.
  clear: (side: string) => `They match. Move them clear, so opening ${side} doesn’t drag them along.`,
  straightIn: (side: string, towardsYou: boolean) => `They match: just open ${side}${towardsYou ? ' towards you' : ''}.`,
  close: () => 'Slide them into the gap and close.',
};
