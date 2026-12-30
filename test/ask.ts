import { type AskCoach, answers } from '../src/app/answers';

/** Stands in for the worker, which there isn't one of here. Whatever passes is copied, as it would be. */
export const ask = (async (name: keyof typeof answers, ...args: unknown[]) =>
  structuredClone((answers[name] as (...args: unknown[]) => unknown)(...structuredClone(args)))) as AskCoach;
