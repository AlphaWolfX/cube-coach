import type { Turn } from '../cube/state';
import { type Cross, CROSS_EDGES, type CrossEdge, codeOf, faceOf, isSide, turnCross } from './edges';
import { crossDistance } from './distance';
import { type Reading, isInPlace, targetOf } from './reading';
import { type Landing, say } from './words';

/** What a sentence is about. For the same turn, and saving as much, the earlier kind is said. */
export const IDEA_KINDS = [
  /** Several side turns in a row that each drop one edge in and ready the next. */
  'chain',
  /** One edge sits where another belongs, and one turn exchanges them. */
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
  /** An edge that's in comes out to make room, and goes back. */
  'aside',
  /** A flipped edge has to come out to the side. */
  'flip',
  /** A turn brings an edge and its gap together. */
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
  /** Turns it saves, compared with not doing it. */
  saves: number;
}

function idea(kind: IdeaKind, text: string, [from, to]: readonly [number, number], edges: readonly number[], saves = 0): Idea {
  return { kind, text, from, to, edges: edges.map((edge) => CROSS_EDGES[edge]), saves };
}
const turn = (i: number) => [i, i + 1] as const;

/** An edge that a turn helps while it drops another in. */
interface Carry { edge: number; ready: boolean; saves: number }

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
    ...findParking(reading, carries),
    ...findRelative(reading),
    ...steps.flatMap((_, i) => preparation(reading, i)),
  ];
}

/** The turn that parked this edge for turn i to carry, or -1. */
const parkedAt = ({ steps }: Reading, edge: number, i: number): number =>
  steps.findIndex(({ parks }) => parks?.edge === edge && parks.carriedBy === i);

/** The edge that turn i helps most while dropping another in. */
function carriedBy(reading: Reading, i: number): Carry | null {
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

function doubleJob(reading: Reading, i: number, carry: Carry | null): Idea[] {
  if (!carry) return [];
  const { steps, crosses, offsets } = reading;
  const face = faceOf(steps[i].code);
  const placed = steps[i].places!;
  const edges = [placed, carry.edge];
  if (carry.ready && !offsets[i] && crosses[i][carry.edge] >> 1 === placed) {
    return [idea('swap', say.swap(face, placed, carry.edge), turn(i), edges, carry.saves)];
  }
  const landing = landingOf(reading, placed, i + 1);
  return [idea('double', say.double(face, placed, landing, carry.edge, carry.ready), turn(i), edges, carry.saves)];
}

/** How to say where an edge is, once it's in. */
function landingOf(reading: Reading, edge: number, i: number): Landing {
  if (!reading.offsets[i]) return 'home';
  const away = [1, 3, 2].find((places) => isInPlace(reading, (edge + places) % 4, i));
  return away ? { edge: (edge + away) % 4, where: away === 2 ? 'opposite' : 'beside' } : 'first';
}

function findParking({ steps }: Reading, carries: readonly (Carry | null)[]): Idea[] {
  const parking: Idea[] = [];
  steps.forEach(({ parks }, i) => {
    const carry = parks && carries[parks.carriedBy];
    if (!carry || carry.edge !== parks.edge) return;
    const { code, places } = steps[parks.carriedBy];
    const text = say.park(faceOf(code), parks.edge, parking.length > 0);
    parking.push(idea('park', text, turn(i), [places!, parks.edge], carry.saves));
  });
  return parking;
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
  return [idea('relative', say.relative(anchor, lastTurnFixes), turn(i), [anchor], saves)];
}

/** What a turn does for later ones, if it drops nothing in, and which edges it takes out for a moment. */
function preparation(reading: Reading, i: number): Idea[] {
  const { steps, offsets } = reading;
  const { code, places, readies, tipsOut, lifts } = steps[i];
  // Lifting an edge is hard to follow, so a route that does it has something to gain.
  const ideas = lifts.map((edge) => idea('aside', say.aside(edge), turn(i), [edge], 1));
  if (places !== null) return ideas;
  if (readies.length > 1) ideas.push(idea('two', say.two(faceOf(code), readies), turn(i), readies, readies.length - 1));
  else if (tipsOut.length && isSide(code)) ideas.push(idea('flip', say.flip(tipsOut[0]), turn(i), [tipsOut[0]]));
  else if (readies.length) ideas.push(idea('gap', say.gap(faceOf(code), readies[0]), turn(i), readies));
  else if (faceOf(code) === 'U' && !offsets[i + 1]) {
    const matched = [0, 1, 2, 3].filter((edge) => isInPlace(reading, edge, i));
    if (matched.length && i < steps.length - 1) ideas.push(idea('match', say.match(matched), turn(i), matched));
  }
  return ideas;
}
