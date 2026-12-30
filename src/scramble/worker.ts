import { serve } from '../background';
import { pathBetween, randomScramble } from './generate';

const functions = { scramble: randomScramble, path: pathBetween };
export type ScrambleFunctions = typeof functions;

serve(functions);
