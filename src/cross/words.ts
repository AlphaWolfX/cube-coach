import { COLOUR } from '../cube/hold';
import type { Face } from '../cube/state';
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
const landingText = (landing: Landing): string =>
  landing === 'home' ? '' : landing === 'first' ? ', off-centre for now,' : ` ${landing.where} ${edgeName(landing.edge)}`;

export const say = {
  // Ideas.
  chain: () => 'Each side turn drops one edge in and gets the next ready.',
  swap: (side: Face, placed: number, carried: number) =>
    `${Edge(carried)} is in ${edgeName(placed)}’s place: turning ${COLOUR[side]} swaps them and leaves ${edgeName(carried)} ready.`,
  park: (side: Face, edge: number, again: boolean) =>
    (again ? `Then put ${edgeName(edge)} on the ${COLOUR[side]} side.` : `Put ${edgeName(edge)} on the ${COLOUR[side]} side first.`),
  double: (side: Face, placed: number, landing: Landing, carried: number, ready: boolean) =>
    `Turning ${COLOUR[side]} drops ${edgeName(placed)} in${landingText(landing)} and ${
      ready ? `gets ${edgeName(carried)} ready` : `unflips ${edgeName(carried)}`}.`,
  two: (side: Face, edges: readonly number[]) =>
    `One ${COLOUR[side]} turn ${side === 'U' || side === 'D' ? `lines up ${list(edges)}` : `gets ${list(edges)} ready`}.`,
  relative: (anchor: number, lastTurnFixes: boolean) =>
    `Place the others around ${edgeName(anchor)}${lastTurnFixes ? '; one white turn at the end fixes all four' : '. The centres can wait'}.`,
  fits: () => 'All four already fit. Just turn white.',
  flip: (edge: number) => `${Edge(edge)} is flipped, so bring it out to the side.`,
  gap: (side: Face, edge: number) => `Turn ${COLOUR[side]} so ${edgeName(edge)} meets its gap.`,
  match: (edges: readonly number[]) => `Match ${list(edges)} to ${edges.length > 1 ? 'their centres' : 'its centre'} first.`,
  aside: (edge: number) => `${Edge(edge)} steps out for a moment, then goes back.`,
  start: (edge: number, home: boolean) => `Start with ${edgeName(edge)}. ${home ? 'It goes straight in' : 'The centres can wait'}.`,

  // Why a turn in an attempt was wasted.
  idle: (side: Face) => `Turning ${COLOUR[side]} here moved no cross edge.`,
  early: (edge: number) => `${Edge(edge)} went in too early and had to come out again.`,
  lifted: (edge: number) => `${Edge(edge)} was already in and could have stayed.`,
  flipped: (side: Face, edge: number) => `Turning ${COLOUR[side]} left ${edgeName(edge)} flipped, so it couldn’t go straight in.`,
  centres: (edge: number, by: number) =>
    `${Edge(edge)} was ready ${Math.abs(edge - by) === 2 ? 'opposite' : 'beside'} ${edgeName(by)}; the centres can wait.`,
  straightIn: (edge: number) => `${Edge(edge)} could go straight in here.`,
  detour: () => 'There’s a shorter way from here.',

  // The first hint.
  look: (edges: readonly number[]) => (edges.length === 4 ? 'Look at all four white edges.' : `Look at ${list(edges)}.`),
};
