import { type Hold, SOLVING_HOLD, readAlg } from '../cube/hold';
import { applyTurns, isSolved } from '../cube/state';
import {
  type Case, type Choice, type Written, HANDLES, TWO_LOOK_OLL, TWO_LOOK_PLL, afterTop, algorithms, caseOf, describe, lookCase, mentions, moving, nameOfWay, readChunks, readyState, recipe, recognise, suggestion, tellAlgorithm, telling, twoLook,
} from '../lastlayer';
import { type Attempt, type ItemId, type ShownWay, type UsualWay, kindOf, usualWay } from '../training';
import type { Highlight } from '../view3d';
import { type Preferred, caseIn, itemOf } from './coaches';
import { type Hint, type Idea, LAST_LAYER, type Plan, type Walk, endOf, written } from './walk';

const TOPS = ['', 'U', 'U2', "U'"];
const isTop = (text: string) => TOPS.includes(text);
const topOf = ({ chunks: [{ text }] }: Pick<Written, 'chunks'>) => Math.max(0, TOPS.indexOf(text));

/** What to see, and then the algorithm in the pieces it's learned in. A top turn it begins with comes first, unless it's `seenFirst`. */
function algorithmWalk(alg: Written, start: string, hold: Hold, see: Hint, why: string, { after = 0, seenFirst = false } = {}): Walk {
  const lit: Highlight = { pieces: moving(alg, hold) };
  let now = hold;
  const read = (text: string) => {
    const turns = readAlg(text, now);
    now = turns.at(-1)?.hold ?? now;
    return turns;
  };
  const [first, ...rest] = alg.chunks.map(({ text }) => text);
  const top = isTop(first) ? [{ ...see, text: seenFirst ? '' : TOP_FIRST, about: [], turns: read(first) }] : [];
  const seen = [{ ...see, turns: [] }];
  const parts = [...(top.length ? rest : [first, ...rest]), ...(after ? [TOPS[after]] : [])];
  return {
    start, hold, before: [],
    ideas: [...(seenFirst ? [...seen, ...top] : [...top, ...seen]), ...parts.map((text, i) => ({ text: i ? '' : why, turns: read(text), lit, about: [] }))],
  };
}
const TOP_FIRST = 'Turn the top first.';

/** What a case is called, if it's called anything, and what to look for. That's only true from where the first algorithm is done. */
function seeing(it: Case, state: string, isReady = true): Hint {
  const isPll = it.step === 'pll';
  const about = isPll ? telling(state) : LAST_LAYER;
  const name = it.name === it.id && !isPll ? '' : `${it.name}.`;
  return { text: `${name} ${isReady ? it.look : ''}`.trim(), lit: isPll ? { pieces: about } : { colour: 'D' }, about };
}
const BASICS: ReadonlySet<string> = new Set([...TWO_LOOK_OLL, ...TWO_LOOK_PLL]);
/**
 * Why it works, if this is the algorithm that was written about, or else what it's made of. Where nobody has looked at
 * the case yet, `isMet` is false, and a comparison with another one they may not know says nothing.
 */
function whyOf(it: Case, { key, chunks }: Pick<Choice, 'key' | 'chunks'>, isMet = true): string {
  if (it.idea && key === it.algs[0].text && (isMet || mentions(it).every((id) => BASICS.has(id)))) return it.idea;
  return chunks.some(({ name }) => name) ? `${recipe({ chunks: isTop(chunks[0].text) ? chunks.slice(1) : chunks })}.` : '';
}

/** One look at the last layer: what there is to see, and how it goes. */
export interface Look { item: ItemId; walk: Walk }

/** The case on this cube, with the algorithm they use for it. Null unless there's one left to do. */
export function wholeLook(state: string, held: Hold, preferred: Preferred): Look | null {
  const reading = recognise(state, held);
  if (!('case' in reading)) return null;
  const { case: it, hold, ways: [{ before }] } = reading;
  const item = itemOf(it.step, it.id);
  const [alg] = algorithms(it, preferred[item], state, hold);
  return { item, walk: algorithmWalk(alg, state, hold, seeing(it, state, topOf(alg) === before), whyOf(it, alg, false), alg) };
}

/** The same in two looks, where one isn't known yet: the case for each, and how it goes. */
export function lookByLook(state: string, held: Hold, preferred: Preferred): Look[] {
  const whole = wholeLook(state, held, preferred);
  const [first, second] = twoLook(state, held);
  if (!whole || !second) return whole ? [whole] : [];
  const step = kindOf(whole.item) as 'oll' | 'pll';
  const lit: Highlight = step === 'oll' ? { colour: 'D' } : { pieces: LAST_LAYER };
  const walk = algorithmWalk(afterTop(first.alg, first.before), state, whole.walk.hold, { text: first.hint.see, lit, about: [] }, `${recipe(first.alg)}.`);
  const { state: next, hold } = endOf(walk);
  return [{ item: itemOf(step, lookCase(first.id)), walk }, ...lookByLook(next, hold, preferred).filter(({ item }) => kindOf(item) === step)];
}

/** A case as it's met, with the algorithm they use for it. */
export function caseWalk(item: ItemId, preferred?: string): Walk {
  const it = caseOf(caseIn(item));
  const start = readyState(it);
  const [alg] = algorithms(it, preferred);
  return algorithmWalk(alg, start, SOLVING_HOLD, seeing(it, start), whyOf(it, alg), { after: alg.after, seenFirst: true });
}

/** The algorithm someone uses for a last-layer case, and how. `goes` are those at this case, oldest first. */
export function waysOf(item: ItemId, goes: readonly Attempt[]): { usual: UsualWay; /** Null until it's clear. */ theirs: string | null } {
  const usual = usualWay(goes, nameOfWay);
  // Turns nobody else uses may have been a detour that happened to work.
  const isTheirs = usual.alg !== null && (usual.times >= OFTEN || caseOf(caseIn(item)).algs.some(({ text }) => text === usual.alg));
  return { usual, theirs: isTheirs ? usual.alg : null };
}
const OFTEN = 2;

/** One algorithm for a case, to choose from. */
export interface Option extends Choice {
  /** What there is to know about it in a few words, or why it's better than theirs. */
  about: string;
}

export interface Options {
  /** One that's clearly better than theirs first, then as they're listed, and what's only theirs last. */
  all: Option[];
  /** Keys: the one that's taught, the one they use, and one that's clearly better. That's only there until they've chosen. */
  chosen: string;
  theirs: string | null;
  better: string | null;
  /** How they do it, as their goes show. */
  usual: UsualWay;
}

/** Every algorithm for a case that can be chosen, their own among them. */
export function choicesFor(item: ItemId, preferred: string | undefined, goes: readonly Attempt[], taught = preferred): Options {
  const it = caseOf(caseIn(item));
  const { usual, theirs } = waysOf(item, goes);
  const tip = theirs && preferred === undefined ? suggestion(it, theirs, usual.turnMs ?? 0) : null;
  const chosen = algorithms(it, taught)[0];
  const read = (...texts: (string | null | undefined)[]) => texts.flatMap((text) => (text ? algorithms(it, text).slice(0, 1) : []));
  const listed = algorithms(it);
  const isSame = (a: Choice, b: Choice) => a.key === b.key || (!listed.some(({ key }) => key === b.key) && nameOfWay(a.key) === nameOfWay(b.key));
  const all = [...read(tip?.alg), ...listed, ...read(preferred, taught, theirs)].filter((choice, i, list) => list.findIndex((one) => isSame(one, choice)) === i);
  return {
    all: all.map((choice) => ({ ...choice, about: tip?.alg === choice.key ? tip.why : describe(readChunks(choice.key)) })),
    chosen: chosen.key, theirs: theirs && all.find(({ key }) => nameOfWay(key) === theirs)!.key, better: tip?.alg ?? null, usual,
  };
}

/** The algorithm that's being shown in a drill, whichever side it's done from. */
export function drilled(item: ItemId, { alg: index, top, front, from }: ShownWay, preferred: Preferred): Walk {
  const it = caseOf(caseIn(item));
  const alg = algorithms(it, preferred[item])[index];
  return algorithmWalk(afterTop(alg, top), from, { up: 'D', front }, seeing(it, from, !topOf(alg)), whyOf(it, alg));
}

/** The same for the cube in their hands, in patterns small enough to remember: what to see and why it works first, and then what each pattern and each turn does. */
export function drillLesson(item: ItemId, way: ShownWay, preferred: Preferred): Walk {
  const walk = drilled(item, way, preferred);
  const { chunks } = afterTop(algorithms(caseOf(caseIn(item)), preferred[item])[way.alg], way.top);
  const [seen] = walk.ideas.filter(({ turns }) => !turns.length);
  const [top, parts] = [walk.ideas.slice(0, walk.ideas.indexOf(seen)), walk.ideas.slice(walk.ideas.indexOf(seen) + 1)];
  const told = tellAlgorithm({ chunks: chunks.slice(top.length) });
  const [{ lit }] = parts;
  let at = 0;
  const turns = parts.flatMap((part) => part.turns);
  return {
    ...walk,
    ideas: [
      ...top.map((idea) => ({ ...idea, look: '' })),
      ...told.flatMap(({ pattern, goal, turns: does }, i) => does.map((does, k): Idea => {
        const made = { turns: [turns[at++]], joins: k > 0 };
        return i || k ? { look: pattern, text: (!k && goal) || does, lit, about: [], ...made } : { ...seen, look: seen.text, text: parts[0].text || goal || does, ...made };
      })),
    ],
  };
}

/** The same in the pieces a hand makes in one go, each with one thing to think. Only for the algorithms somebody wrote that for. */
export function handLesson(item: ItemId, way: ShownWay, preferred: Preferred): Walk {
  const it = caseOf(caseIn(item));
  const alg = algorithms(it, preferred[item])[way.alg];
  if (alg.key !== it.algs[0].text) return drillLesson(item, way, preferred);
  const { top, idea, parts } = HANDLES[it.id];
  // R2 may be the end of one piece and the beginning of the next.
  const written = afterTop({ ...alg, chunks: parts.map(([text]) => ({ text, name: null })) }, way.top);
  const see = seeing(it, way.from);
  const walk = algorithmWalk(written, way.from, { up: 'D', front: way.front }, see, '');
  const pieces = walk.ideas.filter(({ turns }) => turns.length);
  // The top may have to be turned first.
  const first = pieces.length - parts.length;
  return {
    ...walk,
    ideas: pieces.map((piece, i): Idea => ({
      ...piece, lit: see.lit, look: i < first ? top : idea, text: i < first ? [top, idea].filter(Boolean).join(' ') : parts[i - first][1] || idea,
    })),
  };
}

/** Only the top still has to be turned. Null if that isn't so. */
export function lastTurn(state: string, hold: Hold): Walk | null {
  const turn = [hold.up, `${hold.up}2`, `${hold.up}'`].find((one) => isSolved(applyTurns(state, one)));
  if (!turn) return null;
  return { start: state, hold, before: [], ideas: [{ text: 'Only the top is left.', look: '', turns: written(hold, turn), lit: { pieces: LAST_LAYER }, about: [] }] };
}

/** What to keep in colour while a case is practised, from the cube it starts with. Null is everything: a last layer has to be known as it is. */
export function lastLayerLight(_item: ItemId, _start: string): Highlight | null {
  return null;
}

/** The case on this cube, and what to say about it before its turns. */
export function lastLayerPlan(state: string, hold: Hold, preferred: Preferred): Plan | null {
  const whole = wholeLook(state, hold, preferred);
  if (!whole) return null;
  const { ideas } = whole.walk;
  // The top and what there is to see, in one go.
  const seen = ideas.slice(0, ideas.findIndex(({ turns }) => !turns.length) + 1);
  return { walk: whole.walk, hints: [{ ...seen.at(-1)!, text: seen.map(({ text }) => text).join(' ') }] };
}
