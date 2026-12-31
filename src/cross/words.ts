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

/** How a turn helps an edge that it doesn't drop in. */
export interface Help { edge: number; ready: boolean }
const helping = ({ edge, ready }: Help): string => `${ready ? 'set up' : 'unflip'} ${color(edge)}`;
const helps = ({ edge, ready }: Help): string => `${ready ? 'sets up' : 'unflips'} ${color(edge)}`;

/** A turn that could have been done, named so it can't be taken for the one that was. */
function instead({ face, quarters }: Turn, done: Turn): string {
  if (face !== done.face) return `Turning ${COLOUR[face]}`;
  return quarters === 2 ? 'A half turn' : done.quarters === 2 ? 'A quarter turn' : 'The other way';
}

export const say = {
  // Ideas.
  chain: () => 'One edge drops in, the next gets ready.',
  swap: (placed: number, carried: number) =>
    `${Color(placed)} goes in, ${color(carried)} comes out ready.`,
  /** On its own side it looks solved, so it has to be clear that it isn't. "Then" follows another edge put somewhere. */
  park: (side: Face, edge: number, again: boolean) =>
    `Put ${color(edge)} on the ${COLOUR[side]} side${CROSS_EDGES[edge] === side ? ' for now' : again ? '' : ' first'}.`,
  double: (placed: number, landing: Landing, help: Help) =>
    `${Color(placed)} goes in${landing === 'first' ? ' off-center' : ''} and ${helps(help)}.`,
  drops: (placed: number, landing: Landing) =>
    (landing === 'first' ? `The ${color(placed)} edge goes in.` : `The ${color(placed)} edge drops in${lands(landing)}.`),
  along: (side: Face, edge: number) => `Bring ${color(edge)} to the ${COLOUR[side]} side first.`,
  two: (side: Face, edges: readonly number[]) =>
    `Turn ${COLOUR[side]}: ${edges.length < 2 ? `${color(edges[0])} drops` : `${list(edges)} drop`} in.`,
  /** `isIn`: it already was before the turn this is about. */
  relative: (anchor: number, isIn: boolean) => (isIn ? `Place the others around ${color(anchor)}.` : say.drops(anchor, 'first')),
  fits: () => 'Turn white to match the centers.',
  flip: (edge: number) => `${Color(edge)} is flipped: bring it out first.`,
  gap: (side: Face, edge: number) => (side === 'U' ? `Turn white: bring the gap to ${color(edge)}.` : `Bring ${theEdge(edge)} to its gap.`),
  match: (edges: readonly number[]) => `Match ${list(edges)} to ${edges.length > 1 ? 'their centers' : 'its center'} first.`,
  aside: (edge: number, help: Help) => `${Color(edge)} steps out to ${helping(help)}.`,
  asideAndBack: (edge: number, help: Help) => `${Color(edge)} ${helps(help)} on its way back.`,
  start: (edge: number, home: boolean) => `Start with ${theEdge(edge)}.`,
  /** The turns that nothing else is said about: what they put in, and whether the last one matches white to the centers. */
  rest: (placed: readonly number[], { matches }: { isFirst: boolean; matches: boolean }) => {
    return placed.length ? `${capital(list(placed))} ${placed.length > 1 ? 'go' : 'goes'} in${matches ? ', lined up' : ''}.` : matches ? 'One white turn lines them all up.' : '';
  },

  // Why a turn in an attempt was wasted: what it did.
  idle: (_side: Face) => 'That turn moved no cross edge.',
  early: (edge: number) => `${Color(edge)} went in too early.`,
  lifted: (edge: number) => `Leave ${color(edge)} where it is.`,
  flipped: (_side: Face, edge: number) => `That turn left ${color(edge)} flipped.`,
  centres: (edge: number, by: number) =>
    `${Color(edge)} could go in${near({ edge: by, where: Math.abs(edge - by) === 2 ? 'opposite' : 'beside' })} first.`,

  // Or what another turn would have done.
  wouldDouble: (turn: Turn, done: Turn, placed: number, landing: Landing, help: Help) =>
    `${instead(turn, done)} places ${color(placed)}, ${helps(help)}.`,
  wouldReady: (turn: Turn, done: Turn, edges: readonly number[]) => `${instead(turn, done)} sets up ${list(edges)}.`,
  wouldMatch: (turn: Turn, done: Turn, edges: readonly number[]) =>
    `${instead(turn, done)} lines up ${list(edges)}.`,
  couldStepOut: (edge: number, help: Help) => `${Color(edge)} could step out to ${helping(help)}.`,
  couldGoIn: (edge: number, landing: Landing) => (landing === 'home' ? `${Color(edge)} could go straight in here.`
    : landing === 'first' ? `${Color(edge)} could go in here.` : `${Color(edge)} could go in${near(landing)} here.`),
  detour: () => 'There’s a shorter way from here.',

  // The first hint.
  look: (edges: readonly number[]) => (edges.length === 4 ? 'Look at all four white edges.' : `Look at the ${list(edges)} edge${edges.length > 1 ? 's' : ''}.`),
};
