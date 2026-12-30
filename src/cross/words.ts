import { COLOUR } from '../cube/hold';
import type { Face, Turn } from '../cube/state';
import { CROSS_EDGES } from './edges';

/**
 * Every sentence the cross coach can say, in one place. They name colours, never
 * turns, left or right, so they're true however the cube is held. "Ready" always
 * means one turn from dropping in.
 */

const edgeName = (edge: number): string => `white-${COLOUR[CROSS_EDGES[edge]]}`;
const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
const list = (edges: readonly number[]): string => {
  const names = edges.map(edgeName);
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
};
const Edge = (edge: number): string => capital(edgeName(edge));

/**
 * Where an edge lands. While white is off its centres, that's told by an edge
 * that's already in, or, for the first edge, not at all.
 */
export type Landing = 'home' | 'first' | { edge: number; where: 'beside' | 'opposite' };
const near = (landing: Exclude<Landing, string>): string => ` ${landing.where} ${edgeName(landing.edge)}`;

/** How a turn helps an edge that it doesn't drop in. */
export interface Help { edge: number; ready: boolean }
const helping = ({ edge, ready }: Help): string => (ready ? `get ${edgeName(edge)} ready` : `unflip ${edgeName(edge)}`);

/** A turn that could have been done, named so it can't be taken for the one that was. */
function instead({ face, quarters }: Turn, done: Turn): string {
  const side = COLOUR[face];
  if (face !== done.face) return `Turning ${side} here`;
  if (quarters === 2) return `A half turn of ${side}`;
  return done.quarters === 2 ? `A quarter turn of ${side}` : `Turning ${side} the other way`;
}

export const say = {
  // Ideas.
  chain: () => 'Each side turn drops one edge in and gets the next ready.',
  swap: (side: Face, placed: number, carried: number) =>
    `${Edge(carried)} is in ${edgeName(placed)}’s place: turning ${COLOUR[side]} drops ${edgeName(placed)} in and leaves ${edgeName(carried)} ready.`,
  /** The reason is left out if the next sentence gives it, and "then" follows another edge put somewhere. */
  park: (side: Face, { edge, ready }: Help, { again, reason }: { again: boolean; reason: boolean }) => {
    // On its own side it looks solved, so it has to be clear that it isn't.
    const own = CROSS_EDGES[edge] === side;
    const verb = own ? 'park' : 'put';
    const put = `${again ? `Then ${verb}` : capital(verb)} ${edgeName(edge)} on the ${COLOUR[side]} side`;
    const first = own || again ? '' : ' first';
    const why = reason ? `, so turning ${COLOUR[side]} ${ready ? 'gets it ready' : 'unflips it'}` : own ? ' for now' : '';
    return `${put}${first}${why}.`;
  },
  double: (side: Face, placed: number, landing: Landing, { edge, ready }: Help) =>
    `Turning ${COLOUR[side]} drops ${edgeName(placed)} in${
      landing === 'home' ? '' : landing === 'first' ? ', off-center for now,' : near(landing)} and ${
      ready ? `gets ${edgeName(edge)} ready` : `unflips ${edgeName(edge)}`}.`,
  drops: (side: Face, placed: number, landing: Landing) =>
    `Turning ${COLOUR[side]} drops ${edgeName(placed)} in${landing === 'home' ? '' : landing === 'first' ? ', off-center for now' : near(landing)}.`,
  along: (side: Face, edge: number) => `Turning ${COLOUR[side]} takes ${edgeName(edge)} along. It goes in later.`,
  two: (side: Face, edges: readonly number[]) => `One ${COLOUR[side]} turn gets ${list(edges)} ready to drop in.`,
  linesUp: (side: Face, edges: readonly number[]) => `One ${COLOUR[side]} turn lines up ${list(edges)}.`,
  /** `isIn`: it already was before the turn this is about. */
  relative: (anchor: number, isIn: boolean, lastTurnFixes: boolean) =>
    `${isIn ? `Place the others around ${edgeName(anchor)}` : `${Edge(anchor)} can go in off-center`}${
      lastTurnFixes ? `${isIn ? ';' : ':'} one white turn at the end fixes all four` : `${isIn ? '. M' : ': m'}atch the centers later`}.`,
  fits: () => 'All four already fit. Just turn white.',
  flip: (edge: number) => `${Edge(edge)} is flipped, so bring it out to the side.`,
  gap: (side: Face, edge: number) => `Turn ${COLOUR[side]} so ${edgeName(edge)} meets its gap.`,
  match: (edges: readonly number[]) => `Match ${list(edges)} to ${edges.length > 1 ? 'their centers' : 'its center'} first.`,
  aside: (edge: number, help: Help) => `${Edge(edge)} steps out to ${helping(help)}, then goes back.`,
  asideAndBack: (edge: number, help: Help) => `${Edge(edge)} steps out, to ${helping(help)} on its way back.`,
  start: (edge: number, home: boolean) => `Start with ${edgeName(edge)}. ${home ? 'It goes straight in' : 'Match the centers later'}.`,
  /** The turns that nothing else is said about: what they put in, and whether the last one matches white to the centers. */
  rest: (placed: readonly number[], { isFirst, matches }: { isFirst: boolean; matches: boolean }) => {
    const parts = [...(placed.length ? [`${list(placed)} ${placed.length > 1 ? 'go' : 'goes'} in`] : []), ...(matches ? ['one white turn lines all four up'] : [])];
    return parts.length ? `${capital(`${isFirst ? '' : 'then '}${parts.join(', and ')}`)}.` : '';
  },

  // Why a turn in an attempt was wasted: what it did.
  idle: (side: Face) => `Turning ${COLOUR[side]} here moved no cross edge.`,
  early: (edge: number) => `${Edge(edge)} went in too early: the best way on takes it out again.`,
  lifted: (edge: number) => `${Edge(edge)} was already in and could have stayed.`,
  flipped: (side: Face, edge: number) => `Turning ${COLOUR[side]} left ${edgeName(edge)} flipped, so it couldn’t go straight in.`,
  centres: (edge: number, by: number) =>
    `${Edge(edge)} could go in ${Math.abs(edge - by) === 2 ? 'opposite' : 'beside'} ${edgeName(by)} before you match the centers.`,

  // Or what another turn would have done.
  wouldDouble: (turn: Turn, done: Turn, placed: number, landing: Landing, help: Help) =>
    `${instead(turn, done)} would drop ${edgeName(placed)} in${
      landing === 'home' ? '' : landing === 'first' ? ' off-center' : near(landing)} and ${helping(help)}.`,
  wouldReady: (turn: Turn, done: Turn, edges: readonly number[]) => `${instead(turn, done)} would get ${list(edges)} ready.`,
  wouldMatch: (turn: Turn, done: Turn, edges: readonly number[]) =>
    `${instead(turn, done)} would match ${list(edges)} to ${edges.length > 1 ? 'their centers' : 'its center'}.`,
  couldStepOut: (edge: number, help: Help) => `${Edge(edge)} could step out to ${helping(help)}, then go back.`,
  couldGoIn: (edge: number, landing: Landing) => (landing === 'home' ? `${Edge(edge)} could go straight in here.`
    : landing === 'first' ? `${Edge(edge)} could go in here, off-center for now.`
      : `${Edge(edge)} could go in${near(landing)} here.`),
  detour: () => 'There’s a shorter way from here.',

  // The first hint.
  look: (edges: readonly number[]) => (edges.length === 4 ? 'Look at all four white edges.' : `Look at ${list(edges)}.`),
};
