import { isClean } from './skill';
import { median } from './targets';
import type { Attempt } from './types';

/** How someone does a last-layer case, as their goes at it show. */
export interface UsualWay {
  /** The algorithm they use. Null if it never went right with one that's known. */
  alg: string | null;
  /** In how many of these goes. */
  times: number;
  /** Milliseconds they usually take for it. Null without goes. */
  seeMs: number | null;
  turnMs: number | null;
  /** Solves it came up in, in how many of those it was done in one look, and when it did last. */
  met: number;
  inOne: number;
  last: string | null;
}

/** Someone who changed to another algorithm uses that one by now. */
const LATEST = 3;
const RECENT = 5;

/** `goes` are those at one case, oldest first. `name` brings turns that mean the same to the same text. */
export function usualWay(goes: readonly Attempt[], name: (alg: string) => string = (alg) => alg): UsualWay {
  const used = goes.filter(isClean).flatMap((go) => {
    const text = go.alg ?? go.own;
    return text ? [{ go, alg: name(text) }] : [];
  });
  const latest = used.slice(-LATEST).map(({ alg }) => alg);
  const lately = (alg: string) => latest.filter((one) => one === alg).length;
  // The newest of those that are used as often.
  const alg = latest.reduceRight<string | null>((best, one) => (best === null || lately(one) > lately(best) ? one : best), null);
  const all = used.filter((one) => one.alg === alg);
  const same = all.slice(-RECENT).map(({ go }) => go);
  const usual = (list: number[]) => (list.length ? median(list) : null);
  // Twice in one solve is one solve.
  const solves = new Map(goes.filter(({ source }) => source === 'solve').map((go) => [go.at, go]));
  return {
    alg, times: all.length, seeMs: usual(same.flatMap(({ seeMs }) => seeMs ?? [])), turnMs: usual(same.map(({ turnMs }) => turnMs)),
    met: solves.size, inOne: [...solves.values()].filter(isClean).length, last: [...solves.keys()].at(-1) ?? null,
  };
}
