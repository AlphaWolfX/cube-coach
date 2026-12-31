import type { Idea } from './explain';

/**
 * Everything the pair coach can say, in one place. The cube lights up the two pieces, so they're just "the corner"
 * and "the edge", and "they" is both. Sides go by colour: "open orange" means turn the orange side so the slot comes
 * up. Every line is about the turn that's due, and about what it does with the pieces.
 */
export type Piece = 'corner' | 'edge';
export const other = (piece: Piece): Piece => (piece === 'corner' ? 'edge' : 'corner');

export const say = {
  // Turns of the top, by what they get ready.
  aboveSlot: () => 'Bring the corner above its slot.',
  offSide: (side: string) => `They match. Slide them off the ${side} side.`,
  slideIn: () => 'Slide them into their slot.',
  toHide: (piece: Piece, side: string) => `Hide the ${piece} on the ${side} side.`,
  outOfTheWay: (piece: Piece | null) => `Move ${piece ? `the ${piece}` : 'them'} out of the way first.`,
  intoPlace: (piece: Piece) => `First bring the ${piece} to its spot.`,
  across: (piece: Piece) => `Bring the ${piece} across.`,
  toMeet: (piece: Piece) => `Bring the ${piece} where the ${other(piece)} comes up.`,
  away: (piece: Piece) => `Move the ${piece} away, to split them.`,
  toPartner: (piece: Piece) => (piece === 'corner' ? 'Slide the corner onto its edge.' : 'Slide the edge next to its corner.'),
  toSide: (side: string) => `Bring the corner to the ${side} side.`,
  ontoSide: (side: string) => `Slide the corner onto the ${side} side.`,
  overSlot: (piece: Piece) => `Bring the ${piece} over the slot.`,
  aside: (piece: Piece | null) => (piece ? `Slide the ${piece} aside: it stays up.` : 'Slide them aside, so they stay up.'),
  whiteStays: () => 'Slide them aside: white stays sideways.',
  lineUp: () => 'Turn the top to line them up.',

  // Opening a side.
  /** The most useful sentence there is: it holds for every last opening. */
  rule: (top: string, side: string) => `The edge is ${top} on top: open ${side}.`,
  /** What to look at for it, and what it does with the pieces. */
  onTop: (top: string) => `The edge is ${top} on top.`,
  meets: (side: string) => `Open ${side}: the corner meets its edge.`,
  straightIn: (side: string) => `They match: just open ${side}.`,
  slotUp: (side: string) => `Open ${side}: their slot comes up.`,
  hide: (piece: Piece) => `Hide the ${piece}: now only the ${other(piece)} moves.`,
  /** They touch, but don't match. */
  split: (piece: Piece) => `Hide the ${piece}, so they split up.`,
  /** The same for someone who isn't told what's wrong beside it. */
  splitAlone: (piece: Piece) => `They don’t match: hide the ${piece}.`,
  lift: (piece: Piece, how: 'twisted' | 'flipped' | 'back' | null) => (how === 'back' ? `Lift the ${piece} back out.` : `Lift the ${how ? `${how} ` : ''}${piece} out.`),
  liftToo: (piece: Piece) => `The ${piece} comes up too.`,
  liftBoth: (match: boolean) => (match ? 'Lift them out as one.' : 'Lift both out.'),
  keepOpen: (piece: Piece) => `The ${piece} comes up. Leave it open.`,
  openFirst: (side: string) => `Open ${side}.`,

  // Either way.
  trade: (up: Piece) => `The ${other(up)} hides, the ${up} comes up.`,
  hides: (piece: Piece) => `The ${piece} hides, the ${other(piece)} stays up.`,
  beside: (piece: Piece) => `The ${piece} comes up beside its ${other(piece)}.`,
  withCorner: () => 'The edge comes up with its corner.',
  tips: (edge: 'hides' | 'comes up' | null) => (!edge ? 'White tips to the side.'
    : edge === 'hides' ? 'White tips to the side, the edge hides.' : 'White tips, the edge comes up.'),
  tipTogether: () => 'Both tip over together.',
  swings: (match: boolean) => `The corner swings around${match ? ' to its edge' : ''}.`,

  // Closing it.
  home: (side: string) => `Close ${side}: the pair drops in.`,
  justClose: (side: string) => `They match: just close ${side}.`,
  goesIn: (piece: Piece | null) => (piece ? `The ${piece} goes in, for now.` : 'Both go in, for now.'),
  backUp: (piece: Piece | null) => (piece ? `The ${piece} comes back up.` : 'Both come back up.'),
  close: (side: string, stays: Piece | 'they' | null) =>
    `Close ${side}${!stays ? ' again' : stays === 'they' ? ': they stay up' : `: the ${stays} stays up`}.`,

  /** `side` was at the back, and it's the one the turns need. */
  rotate: (side: string, now: 'R' | 'L' | 'F') => `Turn the cube: ${side} ${{ R: 'to your right', L: 'to your left', F: 'in front' }[now]}.`,
};

/** What's wrong with the two, above the line on what to do. */
export const wrong = {
  white: 'White’s up.',
  clash: 'They don’t match.',
  apart: 'They’re apart.',
  corner: 'The corner’s stuck in a slot.',
  edge: 'The edge is stuck in a slot.',
  turned: 'Both are in, but wrong.',
  elsewhere: 'Both are in the wrong slot.',
};
/** And when nothing is, what's going on. */
export const GOALS: Record<Idea, string> = { separate: 'Free them up.', pair: 'Pair them up.', insert: 'They’re a pair: put them in.' };

/** A step in a few words to remember, by its key, and by what was said before it. */
function beatOf(key: string, first = ''): string {
  const [, name] = /(corner|edge)/.exec(key) ?? [];
  const [piece, isIt] = [name as Piece, first.includes(name)];
  if (key.startsWith('tuck')) return isIt ? 'hide it again' : `hide the ${piece}`;
  if (/^(clash|half|part)/.test(key)) return `split them: hide the ${piece}`;
  if (key.startsWith('park')) return `drop the ${/flip|edge/.test(key) ? 'edge' : 'corner'} in`;
  if (key === 'tip-to-edge') return `slide ${first.includes('corner') ? 'it' : 'the corner'} over the edge`;
  if (key.startsWith('tip')) return 'tip white sideways';
  if (key === 'swing-first') return 'swing the corner around';
  if (key === 'lift-to-edge') return 'lift the corner to its edge';
  if (key === 'lift-corner-past') return 'edge down, corner up';
  if (key === 'lift-edge-past') return 'corner down, edge up';
  if (/^(lift-b|keep)/.test(key)) return 'lift both out';
  if (key.startsWith('lift')) return key.endsWith('back') ? 'lift it back out' : `lift the ${piece} out`;
  const isAboutCorner = first.includes('corner');
  switch (key) {
    case 'rule': return isAboutCorner ? 'put it above its slot' : 'corner above its slot';
    case 'slide-over': return isAboutCorner ? 'slide it over the edge' : `slide the corner over ${first.includes('edge') ? 'it' : 'the edge'}`;
    case 'corner-swings': return isAboutCorner ? 'swing it to its edge' : `swing the corner to ${first.includes('edge') ? 'it' : 'its edge'}`;
    default: return first.includes('up') ? 'bring it over' : `bring the ${other(piece)} to it`;
  }
}
/** These only follow from what the step before them did. */
const FOLLOWS = /-rises$|^slide-over$/;
const QUIET = /^(close|clear|straight-in|slide-away|just-close|also-.*)$/;
const END = 'put them in.';
const MOST_WORDS = 8;

/** A whole way in one breath, by the keys of its steps: "Hide the corner, bring the edge to it." */
export function recapOf(steps: readonly string[]): string {
  // Lifting one and then the other is one thing to remember.
  const [one, two] = steps;
  const keys = [...(/^lift-(corner|edge)-(?!past)/.test(one) && /^lift-(corner|edge)-(?!past|back)/.test(two) ? ['lift-both', ...steps.slice(2)] : steps)].filter((key) => !QUIET.test(key));
  if (!keys.length) return `Already a pair: ${END}`;
  // Three things are what someone can keep in mind: how it begins, and what brings the two together.
  const last = keys.length > 2 && FOLLOWS.test(keys.at(-1)!) ? keys.at(-2)! : keys[1] && keys.at(-1)!;
  const first = beatOf(keys[0]);
  // Eight words are what's read at a glance: how it begins, and what brings the two together, or else that they go in.
  const whole = last ? `${first}, ${beatOf(last, first)}.` : `${first}, ${END}`;
  const shorter = wordsIn(whole) > MOST_WORDS ? whole.replace('split them: ', '') : whole;
  const begun = first.replace('split them: ', '');
  const text = wordsIn(shorter) <= MOST_WORDS ? shorter : wordsIn(`${begun}, ${END}`) <= MOST_WORDS ? `${begun}, ${END}` : `${begun}.`;
  return `${text[0].toUpperCase()}${text.slice(1)}`;
}
const wordsIn = (text: string) => text.split(' ').length;

/** What someone did with the two pieces, to go after "instead of". */
export const doing = {
  hidden: (piece: Piece) => `hiding the ${piece} to line up its ${other(piece)}`,
  apart: (piece: Piece) => `hiding the ${piece}`,
  met: (piece: Piece) => `lifting the ${piece} to its ${other(piece)}`,
  out: (piece: Piece) => `lifting the ${piece} out alone`,
  lifted: () => 'lifting both out',
  parked: (piece: Piece) => `leaving the ${piece} in a slot`,
  wrong: () => 'putting them in the wrong way around',
  split: () => 'splitting them up',
  moved: () => 'moving them once they match',
  swung: () => 'swinging the corner to its edge',
  tipped: () => 'tipping white sideways',
  round: () => 'moving them around each other',
};

/** What to try there, by the key of the step that would have come. */
const TRY: Record<string, (side: string) => string> = {
  rule: () => 'put the corner above its slot and open the color that isn’t on top of the edge',
  'straight-in': (side) => `just open ${side}: they already match`,
  clear: (side) => `slide them off the ${side} side: they already match`,
  'lift-block': () => 'lift them out as one: they already match',
  'tip-block': (side) => `open ${side}: both tip over together`,
  'tip-to-edge': () => 'slide the corner over its edge',
  'lift-to-edge': (side) => `open ${side}: the corner comes up beside its edge`,
  'lift-corner-past': () => 'lift the corner out while the edge hides',
  'lift-edge-past': () => 'lift the edge out while the corner hides',
  'tip-and-lift': (side) => `open ${side}: it lifts the edge and tips white sideways`,
  tip: (side) => `open ${side}: it tips white sideways`,
  'swing-first': () => 'swing the corner around first',
  'park-white': () => 'drop the corner in for now: white comes back out sideways',
  'park-flip': () => 'drop the edge in for now: it comes back out turned over',
  'park-corner': () => 'drop the corner in for now and move only the edge',
  'park-edge': () => 'drop the edge in for now and move only the corner',
  'keep-open': (side) => `keep ${side} open while the other one comes out`,
};

export const tryThis = {
  /** Null if there's no short way to say it. */
  idea(key: string, side: string): string | null {
    const [verb, piece] = key.split('-');
    return TRY[key]?.(side)
      ?? (verb === 'lift' ? piece === 'both' ? 'lift both out together' : `lift the ${piece} out first`
        : verb === 'tuck' ? `hide the ${piece} and move only the ${other(piece as Piece)}`
          : ['part', 'half', 'clash'].includes(verb) ? `hide the ${piece} to split them` : null);
  },
  side: (side: string, theirs: string) => `Open ${side} instead of ${theirs}: it’s the same idea in fewer turns`,
};
