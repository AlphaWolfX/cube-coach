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
    ? `White’s facing up. Bring it round so turning ${side} tips it sideways.`
    : `White can’t go in facing up: turning ${side} tips it to the side.`),
  tipAndLift: (side: string, set: boolean) => (set
    ? `Turn the corner into place: opening ${side} lifts the edge and tips white sideways.`
    : `Turning ${side} lifts the edge out and tips white to the side.`),
  clash: (down: Piece, sees: 'white' | 'one' | 'none') => (sees === 'white'
    ? `White’s up, so they don’t match yet: hide the ${down} to part them.`
    : `${sees === 'one' ? 'Only one color matches' : 'They touch but clash'}: hide the ${down} while the ${other(down)} moves away.`),
  tuck: (down: Piece) => `Hide the ${down}, so the next top turn moves only the ${other(down)}.`,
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
  swing: () => 'Turn the top, then close: the corner swings round to its edge.',
  /** The most useful sentence there is: it holds for every last opening. */
  rule: (side: string, set: boolean) => `${set ? 'Put the corner' : 'The corner’s'} above its slot. The edge’s side is ${side}, so open ${side}.`,

  // Insert.
  clear: (side: string) => `They match. Move them clear, so opening ${side} doesn’t drag them along.`,
  straightIn: (side: string, towardsYou: boolean) => `They match: just open ${side}${towardsYou ? ' toward you' : ''}.`,
  close: () => 'Slide them into the gap and close.',

  /** `side` was at the back, and it's the one the turns need. */
  rotate: (side: string, now: 'R' | 'L' | 'F') =>
    `Turn the cube so ${side} is ${{ R: 'on your right', L: 'on your left', F: 'in front' }[now]}, where it opens easily.`,
};

type Verb = 'Open' | 'Close';
/** What one turn is for, for someone who's making it. Short, because the next one is already due. */
export const telling = {
  // Turns of the top, by what they get ready.
  toHide: (piece: Piece, side: string) => `Bring the ${piece} to the ${side} side, where it can hide.`,
  outOfTheWay: (piece: Piece) => `Move the ${piece} out of the way first.`,
  aboveSlot: () => 'Bring the corner above its slot, for an easy insert.',
  clear: () => 'Slide the pair clear, for an easy insert.',
  lineUp: () => 'Turn the top to line them up.',
  overGap: () => 'Slide them right over the gap.',
  across: (piece: Piece) => `Bring the ${piece} across while the ${other(piece)} hides.`,
  toPartner: (piece: Piece) => `Bring the ${piece} to its ${other(piece)}: now they match.`,
  meet: () => 'Bring them round to each other: now they match.',
  aside: () => 'Slide them aside, so they stay on top.',
  under: () => 'Turn the top. Both keep hiding.',
  // Turns of a side.
  home: (verb: Verb, side: string) => `${verb} ${side}: the pair drops in.`,
  bothUp: (verb: Verb, side: string, match: boolean) => `${verb} ${side}: both come up${match ? ' as a pair' : ''}.`,
  trade: (verb: Verb, side: string, up: Piece) => `${verb} ${side}: the ${other(up)} hides, the ${up} comes up.`,
  up: (verb: Verb, side: string, piece: Piece, match: boolean) => `${verb} ${side}: the ${piece} comes up${match ? ` right beside its ${other(piece)}` : ''}.`,
  bothDown: (verb: Verb, side: string) => `${verb} ${side}: both go down for now.`,
  down: (verb: Verb, side: string, piece: Piece, stays: Piece | null) => `${verb} ${side}: the ${piece} hides${stays ? `, the ${stays} stays on top` : ''}.`,
  swings: (verb: Verb, side: string, match: boolean) => `${verb} ${side}: the corner swings round${match ? ' to its edge' : ''}.`,
  gap: (verb: Verb, side: string, isTheirs: boolean) => (isTheirs ? `${verb} ${side}: there’s the gap for them.` : `${verb} ${side}.`),
};

/** What someone did with the two pieces, to go after "instead of". */
export const doing = {
  hidden: (piece: Piece) => `hiding the ${piece} to line up its ${other(piece)}`,
  apart: (piece: Piece) => `hiding the ${piece}`,
  met: (piece: Piece) => `lifting the ${piece} to its ${other(piece)}`,
  out: (piece: Piece) => `lifting the ${piece} out alone`,
  lifted: () => 'lifting both out',
  parked: (piece: Piece) => `leaving the ${piece} in a slot`,
  wrong: () => 'putting them in the wrong way round',
  split: () => 'splitting them up',
  moved: () => 'moving them once they match',
  swung: () => 'swinging the corner to its edge',
  tipped: () => 'tipping white sideways',
  round: () => 'moving them round each other',
};

/** What to try there, by the key of the step that would have come. */
const TRY: Record<string, (side: string) => string> = {
  rule: (side) => `put the corner above its slot and open ${side}: it pairs them on the way in`,
  'straight-in': (side) => `just open ${side}: they already match`,
  clear: (side) => `slide them clear and open ${side}: they already match`,
  'lift-block': () => 'lift them out as one: they already match',
  'tip-block': (side) => `open ${side}: it tips them over together`,
  'tip-to-edge': (side) => `open ${side}: it tips the corner and lifts its edge to it`,
  'lift-to-edge': (side) => `open ${side}: it lifts the corner straight to its edge`,
  'lift-corner-past': () => 'lift the corner out while the edge goes down',
  'lift-edge-past': () => 'lift the edge out while the corner goes down',
  'tip-and-lift': (side) => `open ${side}: it lifts the edge and tips white sideways`,
  tip: (side) => `open ${side}: it tips white sideways`,
  'swing-first': () => 'swing the corner round first',
  'park-white': () => 'drop the corner in for now: white comes back out sideways',
  'park-flip': () => 'drop the edge in for now: it comes back out turned over',
  'park-corner': () => 'drop the corner in for now and turn only the edge',
  'park-edge': () => 'drop the edge in for now and turn only the corner',
  'keep-open': (side) => `keep ${side} open while the other one comes out`,
};

export const tryThis = {
  /** Null if there's no short way to say it. */
  idea(key: string, side: string): string | null {
    const [verb, piece] = key.split('-');
    return TRY[key]?.(side)
      ?? (verb === 'lift' ? piece === 'both' ? 'lift both out together' : `lift the ${piece} out first`
        : verb === 'tuck' ? `hide the ${piece} and turn only the ${other(piece as Piece)}`
          : ['part', 'half', 'clash'].includes(verb) ? `hide the ${piece} to split them` : null);
  },
  side: (side: string, theirs: string) => `Open ${side} instead of ${theirs}: it’s the same idea in fewer turns`,
};
