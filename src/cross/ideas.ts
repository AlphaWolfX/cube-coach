import { EDGE_SLOTS, FACES, type Face, type Turn } from '../cube/state';
import { type Cross, CROSS_EDGES, type CrossEdge, MOVES, codeOf, faceOf, isSide, quartersOf, turnCross } from './edges';
import { crossDistance } from './distance';
import { type Reading, type Step, isInPlace, targetOf } from './reading';
import { type Help, type Landing, say } from './words';

/** What a sentence is about. For the same turn, and saving as much, the earlier kind is said. */
export const IDEA_KINDS = [
  /** Several side turns in a row that each drop one edge in and ready the next. */
  'chain',
  /** One edge sits where another belongs, and the turn that drops that one in leaves it ready. */
  'swap',
  /** An edge is put on a side, so the next edge to go in there carries it along. */
  'park',
  /** The edges go in around each other, and white is matched to the centres later. */
  'relative',
  /** One turn drops an edge in and helps another. */
  'double',
  /** One turn readies several edges. */
  'two',
  /** The edges are right around each other, so only white has to turn. */
  'fits',
  /** The first edge goes straight in. Only said when nothing more useful can be. */
  'start',
  /** An edge that's in comes out to help another, and goes back. */
  'aside',
  /** A flipped edge has to come out to the side. */
  'flip',
  /** A turn leaves one edge ready, usually by bringing it and its gap together. */
  'gap',
  /** White is matched to the centres before anything goes in. */
  'match',
] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

/** One sentence worth saying about a route, and the turns it's about. */
export interface Idea {
  kind: IdeaKind;
  text: string;
  /** The first turn it's about, and the one after the last, counted from 0. */
  from: number;
  to: number;
  edges: CrossEdge[];
  /** Turns it saves, compared with not doing it. Below 0 if it's only there to explain how to begin. */
  saves: number;
}

/**
 * Where an edge goes, just before the turns that take it there. Both are written with the side its white faces first:
 * from `FR` to `UR`, white-red is brought from the front to the white side.
 */
export interface Goal {
  piece: `U${CrossEdge}`;
  place: string;
  /** It's a place on the white side that goes along whenever white turns, whatever the centers say. */
  rides?: 'U';
  /** The edge waits, and white brings that place to it: here. */
  comesTo?: string;
}

function idea(kind: IdeaKind, text: string, [from, to]: readonly [number, number], edges: readonly number[], saves = 0): Idea {
  return { kind, text, from, to, edges: edges.map((edge) => CROSS_EDGES[edge]), saves };
}
const turn = (i: number) => [i, i + 1] as const;

/** An edge that a turn helps while it drops another in. */
interface Carry extends Help { saves: number }

/** Everything that could be said about a route, in no particular order. */
export function findIdeas(reading: Reading): Idea[] {
  const { steps, placedAt } = reading;
  if (placedAt.every((i) => i < 0)) return [idea('fits', say.fits(), [0, steps.length], [0, 1, 2, 3], 1)];
  const carries = steps.map((_, i) => carriedBy(reading, i));
  const chains = findChains(reading, carries);
  const inChain = (i: number) => chains.some(({ from, to }) => i >= from && i < to);
  return [
    ...chains,
    ...steps.flatMap((_, i) => (inChain(i) ? [] : doubleJob(reading, i, carries[i]))),
    ...findParking(reading),
    ...findRelative(reading),
    ...steps.flatMap((_, i) => preparation(reading, i)),
  ];
}

/** The turn that parked this edge for turn i to carry, or -1. */
const parkedAt = ({ steps }: Reading, edge: number, i: number): number =>
  steps.findIndex(({ parks }) => parks?.edge === edge && parks.carriedBy === i);

/** The edge that turn i helps most while dropping another in. */
export function carriedBy(reading: Reading, i: number): Carry | null {
  const { places, readies, tipsOut } = reading.steps[i];
  if (places === null) return null;
  const carries = [...new Set([...readies, ...tipsOut])]
    .map((edge): Carry => ({ edge, ready: readies.includes(edge), saves: savedByCarrying(reading, edge, i) }));
  const parked = ({ edge }: Carry) => parkedAt(reading, edge, i);
  return carries.sort((a, b) => b.saves - a.saves || parked(b) - parked(a) || Number(b.ready) - Number(a.ready))[0] ?? null;
}

/** Turns saved by carrying an edge along in turn i, rather than leaving it where it was. */
function savedByCarrying(reading: Reading, edge: number, i: number): number {
  const { crosses, steps } = reading;
  const parked = parkedAt(reading, edge, i);
  const spot = crosses[parked < 0 ? i : parked][edge];
  const after = crosses[i + 1];
  // If another edge took its place, it couldn't have stayed. Getting it out some other way costs a turn.
  if (after.some((other, e) => e !== edge && other >> 1 === spot >> 1)) return 1;
  const leftBehind = after.map((other, e) => (e === edge ? spot : other)) as unknown as Cross;
  const parkingTurn = parked >= 0 && steps[parked].places === null && !steps[parked].readies.length ? 1 : 0;
  return crossDistance(leftBehind) - crossDistance(after) - parkingTurn;
}

/** Runs of turns where each drops in the edge that the one before got ready. */
function findChains({ steps }: Reading, carries: readonly (Carry | null)[]): Idea[] {
  const chains: Idea[] = [];
  const leadsOn = (i: number) => carries[i]?.ready === true && steps[i + 1].places === carries[i]!.edge;
  for (let from = 0, to; from < steps.length; from = to + 1) {
    for (to = from; leadsOn(to);) to++;
    if (to - from < 2) continue;
    const edges = steps.slice(from, to + 1).map(({ places }) => places!);
    const saves = carries.slice(from, to).reduce((sum, carry) => sum + carry!.saves, 0);
    chains.push(idea('chain', say.chain(), [from, to], edges, saves));
  }
  return chains;
}

/** What it says about a turn that drops an edge in and helps another. */
function doubleJob(reading: Reading, i: number, carry: Carry | null): Idea[] {
  if (!carry) return [];
  const { steps, crosses, offsets } = reading;
  const face = faceOf(steps[i].code);
  const placed = steps[i].places!;
  const edges = [placed, carry.edge];
  if (carry.ready && !offsets[i] && crosses[i][carry.edge] >> 1 === placed) {
    return [idea('swap', say.swap(placed, carry.edge), turn(i), edges, carry.saves)];
  }
  const landing = landingOf(reading, placed, i + 1);
  return [idea('double', say.double(placed, landing, carry), turn(i), [...edges, ...edgeNear(landing)], carry.saves)];
}

/** How to say where an edge is, once it's in. */
export function landingOf(reading: Reading, edge: number, i: number): Landing {
  if (!reading.offsets[i]) return 'home';
  const away = [1, 3, 2].find((places) => isInPlace(reading, (edge + places) % 4, i));
  return away ? { edge: (edge + away) % 4, where: away === 2 ? 'opposite' : 'beside' } : 'first';
}

/** A place by its two sides: the one that white faces there, and the other. */
const placeName = (spot: number): string => {
  const [first, second] = EDGE_SLOTS[spot >> 1].map((facelet) => FACES[Math.floor(facelet / 9)]);
  return spot % 2 ? second + first : first + second;
};

/** The edge that's used to say where another lands. */
export const edgeNear = (landing: Landing): number[] => (typeof landing === 'string' ? [] : [landing.edge]);

/**
 * The most telling thing about the first turn alone, whatever came before it or follows. Of a chain it says which
 * edges this turn is about, so that it's something else at every turn.
 */
export function aboutFirst(reading: Reading): Idea {
  const { places, moves } = reading.steps[0];
  const own = [...doubleJob(reading, 0, carriedBy(reading, 0)), ...findIdeas(reading)]
    .find(({ kind, from }) => from === 0 && kind !== 'chain' && kind !== 'relative');
  if (own) return own;
  if (places !== null) {
    const landing = landingOf(reading, places, 1);
    return idea('start', say.drops(places, landing), turn(0), [places, ...edgeNear(landing)]);
  }
  // Now and then a turn only gets an edge a little nearer. It stays on the side that turns, so the other one says where.
  const edge = moves.find((moved) => reading.placedAt[moved] > 0) ?? moves[0];
  const [before, after] = [0, 1].map((i) => [...placeName(reading.crosses[i][edge])] as Face[]);
  return idea('gap', say.along(after.find((side) => !before.includes(side))!, edge), turn(0), [edge]);
}

const MOST_GOALS = 2;
/** Where a spot on the white side was, this many quarter turns of white ago. */
const backAround = (spot: number, white: number): number => {
  const quarters = (4 - (white % 4)) % 4;
  return quarters ? MOVES[codeOf({ face: 'U', quarters: quarters as Turn['quarters'] })][spot] : spot;
};
/** Where the edges go that an idea is about: simply where its own turns take them. The one that drops in comes first. */
export function goalsFor({ steps, crosses, offsets }: Reading, { kind, from, to, edges }: Idea): Goal[] {
  // The whole cross goes round with white then.
  if (kind === 'fits') return [];
  const turns = steps.slice(from, to);
  const white = turns.filter(({ code }) => faceOf(code) === 'U').reduce((sum, { code }) => sum + quartersOf(code), 0);
  const [before, after] = [crosses[from], crosses[to]];
  const about = edges.map((edge) => CROSS_EDGES.indexOf(edge));
  const goal = (edge: number, spot: number, rides: boolean, more?: Partial<Goal>): Goal => ({ piece: `U${CROSS_EDGES[edge]}`, place: placeName(spot), ...(rides && { rides: 'U' }), ...more });
  const moved = about.filter((edge) => before[edge] !== after[edge]).map((edge) => {
    const isOnWhite = placeName(after[edge]).includes('U');
    // The turns of white among them take a place there along, so that's where it is before those. Unless it's white that takes the edge to a center.
    const rides = isOnWhite && turns.some(({ code, moves }) => faceOf(code) !== 'U' && moves.includes(edge));
    return { isIn: turns.some(({ places }) => places === edge), goal: goal(edge, rides ? backAround(after[edge], white) : after[edge], rides) };
  });
  // If none of them moves, the places move that are meant for them. Next to one that does, those would only distract.
  const goals = moved.length ? moved.sort((a, b) => Number(b.isIn) - Number(a.isIn)).map((one) => one.goal)
    : about.filter((edge) => white % 4 && before[edge] !== targetOf(edge, offsets[from]))
      .map((edge) => goal(edge, targetOf(edge, offsets[from]), true, { comesTo: placeName(targetOf(edge, offsets[to])) }));
  return goals.slice(0, MOST_GOALS);
}

function findParking(reading: Reading): Idea[] {
  return reading.steps.flatMap(({ parks }, i) => {
    if (!parks) return [];
    const { edge, carriedBy: next } = parks;
    return [idea('park', parkText(reading, i), turn(i), [reading.steps[next].places!, edge], savedByCarrying(reading, edge, next))];
  });
}

/** What to say about the edge that turn i parks. `again`: another one was put somewhere before it. */
export function parkText({ steps }: Reading, i: number, again = false): string {
  const { edge, carriedBy: next } = steps[i].parks!;
  return say.park(faceOf(steps[next].code), edge, again);
}

/** The first edge that goes in while white is off its centres, and what the others go around. */
function findRelative({ steps, crosses, offsets, placedAt }: Reading): Idea[] {
  const i = steps.findIndex(({ places }, at) => places !== null && offsets[at + 1] !== 0);
  if (i < 0) return [];
  const already = [0, 1, 2, 3].filter((edge) => placedAt[edge] < i).sort((a, b) => placedAt[a] - placedAt[b])[0];
  const anchor = already ?? steps[i].places!;
  if (placedAt.filter((at, edge) => at >= i && edge !== anchor).length < 2) return [];
  const now = already === undefined ? i + 1 : i;
  const matched = turnCross(crosses[now], codeOf({ face: 'U', quarters: offsets[now] as Turn['quarters'] }));
  const nextWhite = steps.findIndex(({ code }, at) => at > i && faceOf(code) === 'U');
  const lastTurnFixes = nextWhite === steps.length - 1;
  // Matching white first would cost this much more. If white has to turn again anyway, that's one less.
  const saves = 1 + crossDistance(matched) - crossDistance(crosses[now]) - (lastTurnFixes ? 0 : 1);
  return [idea('relative', say.relative(anchor, already !== undefined), turn(i), [anchor], saves)];
}

/** What a turn does for later ones, if it drops nothing in, and which edge it takes out for a moment. */
function preparation(reading: Reading, i: number): Idea[] {
  const { steps, crosses, offsets } = reading;
  const { code, places, readies, tipsOut, lifts } = steps[i];
  if (places !== null) return [];
  const face = faceOf(code);
  // Lifting an edge is hard to follow, so a route that does it has something to gain: right away, or when it goes back.
  const ideas = lifts.flatMap((edge) => {
    const [now, later] = [helpedBy(steps[i]), helpedBy(steps[reading.placedAt[edge]])];
    if (now) return idea('aside', say.aside(edge, now), turn(i), [now.edge, edge], 1);
    return later ? idea('aside', say.asideAndBack(edge, later), turn(i), [later.edge, edge], 1) : [];
  });
  const hasGap = (edge: number) => crosses[i + 1].every((spot) => spot >> 1 !== targetOf(edge, offsets[i + 1]) >> 1);
  if (readies.length > 1) {
    ideas.push(idea('two', say.two(face, readies), turn(i), readies, readies.length - 1));
  } else if (tipsOut.length && isSide(code)) ideas.push(idea('flip', say.flip(tipsOut[0]), turn(i), [tipsOut[0]]));
  else if (readies.length) {
    ideas.push(idea('gap', hasGap(readies[0]) ? say.gap(face, readies[0]) : say.two(face, readies), turn(i), readies));
  } else if (face === 'U' && !offsets[i + 1] && i < steps.length - 1 && steps.slice(0, i).every((step) => step.places === null)) {
    const matched = [0, 1, 2, 3].filter((edge) => isInPlace(reading, edge, i));
    if (matched.length) ideas.push(idea('match', say.match(matched), turn(i), matched));
  }
  return ideas;
}

/** The edge that a turn leaves ready, or at least unflips. */
export function helpedBy({ readies: [ready], tipsOut: [tipped] }: Step): Help | null {
  return ready !== undefined ? { edge: ready, ready: true } : tipped !== undefined ? { edge: tipped, ready: false } : null;
}
