import { COLOUR } from '../cube/hold';
import type { Face, Turn } from '../cube/state';
import { CROSS_EDGES } from './edges';

/**
 * Every sentence the cross coach can say, in one place: for the screen, the voice, practice and the review. An edge
 * goes by its color, and so does a side, so they're true however the cube is held. "Sets up" always means that it's
 * one turn from dropping in then.
 */

const color = (edge: number): string => COLOUR[CROSS_EDGES[edge]];
const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
const list = (edges: readonly number[]): string => {
  const names = edges.map(color);
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};
const Color = (edge: number): string => capital(color(edge));
const theEdge = (edge: number): string => `the ${color(edge)} edge`;

/**
 * Where an edge lands. While white is off its centres, that's told by an edge
 * that's already in, or, for the first edge, not at all.
 */
export type Landing = 'home' | 'first' | { edge: number; where: 'beside' | 'opposite' };
const near = ({ edge, where }: Exclude<Landing, string>): string => ` ${where === 'beside' ? 'next to' : 'across from'} ${color(edge)}`;
const lands = (landing: Exclude<Landing, 'first'>): string => (landing === 'home' ? ' at its center' : near(landing));
const LATER = 'Match the centers later.';

/** How a turn helps an edge that it doesn't drop in. */
export interface Help { edge: number; ready: boolean }
const helping = ({ edge, ready }: Help): string => `${ready ? 'set up' : 'unflip'} ${color(edge)}`;
const helps = ({ edge, ready }: Help): string => `${ready ? 'sets up' : 'unflips'} ${color(edge)}`;

/** A turn that could have been done, named so it can't be taken for the one that was. */
function instead({ face, quarters }: Turn, done: Turn): string {
  if (face !== done.face) return `Turning ${COLOUR[face]} here`;
  return quarters === 2 ? 'A half turn' : done.quarters === 2 ? 'A quarter turn' : 'The other way';
}

export const say = {
  // Ideas.
  chain: () => 'Each turn drops one edge in and sets up the next.',
  swap: (placed: number, carried: number) =>
    `${Color(carried)} sits in ${color(placed)}’s spot. ${Color(placed)} goes in, ${color(carried)} comes out ready.`,
  /** On its own side it looks solved, so it has to be clear that it isn't. "Then" follows another edge put somewhere. */
  park: (side: Face, edge: number, again: boolean) =>
    `${again ? 'Then put' : 'Put'} ${theEdge(edge)} on the ${COLOUR[side]} side${CROSS_EDGES[edge] === side ? ' for now' : again ? '' : ' first'}.`,
  double: (placed: number, landing: Landing, help: Help) =>
    `The ${color(placed)} edge ${landing === 'first' ? 'goes in off-center' : `drops in${lands(landing)}`} and ${helps(help)}.`,
  drops: (placed: number, landing: Landing) =>
    (landing === 'first' ? `The ${color(placed)} edge goes in. ${LATER}` : `The ${color(placed)} edge drops in${lands(landing)}.`),
  along: (side: Face, edge: number) => `Bring ${theEdge(edge)} to the ${COLOUR[side]} side first.`,
  two: (side: Face, edges: readonly number[]) =>
    `Turn ${COLOUR[side]}: ${edges.length < 2 ? theEdge(edges[0]) : list(edges)} can ${edges.length < 2 ? '' : edges.length > 2 ? 'all ' : 'both '}drop in then.`,
  /** `isIn`: it already was before the turn this is about. */
  relative: (anchor: number, isIn: boolean) => (isIn ? `Place the others around ${color(anchor)}. ${LATER}` : say.drops(anchor, 'first')),
  fits: () => 'All four are in. Turn white to match the centers.',
  flip: (edge: number) => `${Color(edge)} is flipped: its white faces sideways. Bring it out first.`,
  gap: (side: Face, edge: number) => (side === 'U' ? `Turn white: bring the gap to ${theEdge(edge)}.` : `Bring ${theEdge(edge)} to its gap.`),
  match: (edges: readonly number[]) => `Match ${list(edges)} to ${edges.length > 1 ? 'their centers' : 'its center'} first.`,
  aside: (edge: number, help: Help) => `${Color(edge)} comes out to ${helping(help)}, then goes back.`,
  asideAndBack: (edge: number, help: Help) => `${Color(edge)} comes out and ${helps(help)} on its way back.`,
  start: (edge: number, home: boolean) => `Start with ${theEdge(edge)}. ${home ? 'It goes straight in.' : LATER}`,
  /** The turns that nothing else is said about: what they put in, and whether the last one matches white to the centers. */
  rest: (placed: readonly number[], { isFirst, matches }: { isFirst: boolean; matches: boolean }) => {
    const parts = [
      ...(placed.length ? [`${list(placed)} ${placed.length > 1 ? 'go' : 'goes'} in`] : []),
      ...(matches ? [placed.length ? 'white lines them up' : 'one white turn lines them all up'] : []),
    ];
    return parts.length ? `${capital(`${isFirst ? '' : 'then '}${parts.join(', and ')}`)}.` : '';
  },

  // Why a turn in an attempt was wasted: what it did.
  idle: (_side: Face) => 'That turn moved no cross edge.',
  early: (edge: number) => `${Color(edge)} went in too early: it has to come out again.`,
  lifted: (edge: number) => `${Color(edge)} was already in. Leave it there.`,
  flipped: (_side: Face, edge: number) => `That turn left ${color(edge)} flipped.`,
  centres: (edge: number, by: number) =>
    `${Color(edge)} could go in${near({ edge: by, where: Math.abs(edge - by) === 2 ? 'opposite' : 'beside' })} before matching the centers.`,

  // Or what another turn would have done.
  wouldDouble: (turn: Turn, done: Turn, placed: number, landing: Landing, help: Help) =>
    `${instead(turn, done)} would put ${color(placed)} in${landing === 'home' ? '' : ' off-center'} and ${helping(help)}.`,
  wouldReady: (turn: Turn, done: Turn, edges: readonly number[]) => `${instead(turn, done)} would set up ${list(edges)}.`,
  wouldMatch: (turn: Turn, done: Turn, edges: readonly number[]) =>
    `${instead(turn, done)} would match ${list(edges)} to ${edges.length > 1 ? 'their centers' : 'its center'}.`,
  couldStepOut: (edge: number, help: Help) => `${Color(edge)} could come out to ${helping(help)}, then go back.`,
  couldGoIn: (edge: number, landing: Landing) => (landing === 'home' ? `${Color(edge)} could go straight in here.`
    : landing === 'first' ? `${Color(edge)} could go in here. ${LATER}` : `${Color(edge)} could go in${near(landing)} here.`),
  detour: () => 'There’s a shorter way from here.',

  // The first hint.
  look: (edges: readonly number[]) => (edges.length === 4 ? 'Look at all four white edges.' : `Look at the ${list(edges)} edge${edges.length > 1 ? 's' : ''}.`),
};
