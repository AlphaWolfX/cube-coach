import type { Turn } from '../cube/state';
import type { Slot } from '../f2l';

/** Where looking ahead begins on a real solve: the cube, the pair to look for, and the turns that are made meanwhile, in cube names. */
export interface AheadStart { state: string; slot: Slot; first: readonly Turn[] }
