import type { Turn } from '../cube/state';
import { type Cross, CROSS_EDGES, type CrossEdge, codeOf, faceOf, isSide, turnCross } from './edges';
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

/** An empty place on the white side, and the edge that belongs there. */
export interface Gap { place: string; colour: CrossEdge }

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
  // Now and then a turn only gets an edge a little nearer.
  const edge = moves.find((moved) => reading.placedAt[moved] > 0) ?? moves[0];
  return idea('gap', say.along(edge), turn(0), [edge]);
}

/** Kinds that are about one edge, and where that goes. The others are about several, or about something to do before that. */
const ABOUT_ONE: readonly IdeaKind[] = ['swap', 'relative', 'double', 'start', 'flip', 'gap'];
/** Where the edge that's said to go somewhere on the first turn belongs, just before that turn: it moves along with white. */
export function gapFor({ steps: [{ places }], offsets }: Reading, { kind, edges }: Idea): Gap | null {
  const edge = places ?? (edges.length === 1 ? CROSS_EDGES.indexOf(edges[0]) : -1);
  if (edge < 0 || !ABOUT_ONE.includes(kind)) return null;
  return { place: `U${CROSS_EDGES[targetOf(edge, offsets[0]) >> 1]}`, colour: CROSS_EDGES[edge] };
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
    ideas.push(idea('two', say.two(readies), turn(i), readies, readies.length - 1));
  } else if (tipsOut.length && isSide(code)) ideas.push(idea('flip', say.flip(tipsOut[0]), turn(i), [tipsOut[0]]));
  else if (readies.length) {
    ideas.push(idea('gap', hasGap(readies[0]) ? say.gap(face, readies[0]) : say.two(readies), turn(i), readies));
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
