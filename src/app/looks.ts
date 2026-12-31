import { type Hold, OPPOSITE, SOLVING_HOLD, cubeFace, readAlg } from '../cube/hold';
import { type Face, applyTurns, isSolved, placeAfter, placeOf } from '../cube/state';
import {
  type Case, type CaseId, type Choice, type EdgeShape, type Quarters, type Written, HANDLES, TWO_LOOK_OLL, afterTop, algorithms, caseOf, casesIn, deciding, describe, edgeLook, edgesFor, edgesOriented, lineUp, lookCase,
  nameOfWay, readChunks, readyState, recognise, suggestion, twoLook,
} from '../lastlayer';
import { type Attempt, type Easier, IN_A_ROW, type ItemId, type ShownWay, type UsualWay, isClean, kindOf, usualWay } from '../training';
import type { Highlight } from '../view3d';
import { type Preferred, bracketIn, caseIn, chunksOf, itemOf } from './coaches';
import { type Hint, type Idea, LAST_LAYER, type Plan, type Walk, endOf, stateAfter, written } from './walk';

const TOPS = ['', 'U', 'U2', "U'"];
const isTop = (text: string) => TOPS.includes(text);
const topOf = ({ chunks: [{ text }] }: Pick<Written, 'chunks'>) => Math.max(0, TOPS.indexOf(text)) as Quarters;

/** The cases someone knows, as far as words can lean on them. */
export type Knows = (id: CaseId) => boolean;
const TWO_LOOKS: ReadonlySet<CaseId> = new Set(TWO_LOOK_OLL);
/** Nobody gets to an algorithm for a whole case before these. */
const knowsTwoLooks: Knows = (id) => TWO_LOOKS.has(id);

const YELLOW: Highlight = { colour: 'D' };
/** Which edges are yellow, for the first of two looks. */
const EDGES: Highlight = { pieces: LAST_LAYER.filter((piece) => piece.length < 3), colour: 'D' };

/** What decides the case on this cube, in colour. All the yellow, a little darker, says where the rest is. */
export function decidingLight(state: string, hold: Hold): Highlight {
  const stickers = deciding(state, hold);
  return stickers.length ? { pieces: [], colour: 'D', quiet: LAST_LAYER, stickers } : YELLOW;
}

/** What to watch while it's turned: the last layer, and the one pair that leaves and comes back. */
function watched(it: Case, key: string, hold: Hold): Highlight {
  const follow = key === it.algs[0].text ? HANDLES[it.id].follow : undefined;
  const sides = follow && [cubeFace(hold, follow === 'front-right' ? 'F' : 'B'), cubeFace(hold, 'R')];
  const pair = sides ? [sides.join(''), `${OPPOSITE[hold.up]}${sides.join('')}`] : [];
  if (it.step === 'pll') return { pieces: [...LAST_LAYER, ...pair] };
  return pair.length ? { ...YELLOW, stickers: pair.flatMap((piece) => [...piece].map((side) => ({ piece, side: side as Face }))) } : YELLOW;
}

/** What an algorithm is like, and one thing to think for each of its pieces. */
export interface Thoughts { /** Empty if there's nothing to say, or if it leans on a case they don't know. */ idea: string; parts: readonly string[] }
export function thoughtsOf(it: Case, { key, chunks }: Pick<Choice, 'key' | 'chunks'>, knows: Knows = knowsTwoLooks): Thoughts {
  if (key !== it.algs[0].text) return { idea: '', parts: (isTop(chunks[0].text) ? chunks.slice(1) : chunks).map(({ name }) => (name ? `${name[0].toUpperCase()}${name.slice(1)}.` : '')) };
  const { idea, parts } = HANDLES[it.id];
  return { idea: casesIn(idea).every(knows) ? idea : '', parts: parts.map(([, thought]) => thought) };
}

interface Telling {
  /** What there is to see, once the top is right. */
  see: Hint;
  /** Said with the turn of the top that comes first, if there's one. */
  top: string;
  parts: readonly string[];
  /** In colour while it's turned. */
  lit: Highlight;
  /** Quarter turns of the top at the end. */
  after?: number;
  /** They see it before the top is turned. */
  seenFirst?: boolean;
}

/** What to line up, what to see then, and the algorithm in the pieces it's learned in. */
function algorithmWalk({ chunks }: Pick<Written, 'chunks'>, start: string, hold: Hold, { see, top: line, parts, lit, after = 0, seenFirst }: Telling): Walk {
  let now = hold;
  const read = (text: string) => {
    const turns = readAlg(text, now);
    now = turns.at(-1)?.hold ?? now;
    return turns;
  };
  const texts = chunks.map(({ text }) => text);
  const top = isTop(texts[0]) ? [{ text: line, lit: seenFirst ? lit : see.lit, about: see.about, turns: read(texts.shift()!) }] : [];
  const seen = [{ ...see, turns: [] }];
  return {
    start, hold, before: [],
    ideas: [...(seenFirst ? [...seen, ...top] : [...top, ...seen]), ...[...texts, ...(after ? [TOPS[after]] : [])].map((text, i) => ({ text: parts[i] ?? '', turns: read(text), lit, about: [] }))],
  };
}

/** What a case is called, unless that's what it looks like, and what to look for. `said`: what they have just been told to line up needn't be said again. */
function seeing(it: Case, state: string, hold: Hold, isReady = true, said = ''): Hint {
  const lit = decidingLight(state, hold);
  const parts = it.look.split(/(?<=\.) /);
  const isNews = (part: string, i: number) => (it.step === 'oll' ? i > 0 : part.split(' ')[0] !== said.split(' ')[0]);
  const news = said ? parts.filter(isNews) : parts;
  const look = isReady ? (news.length ? news : parts).join(' ') : '';
  const name = it.name === it.shape ? '' : `${it.name}.`;
  return { text: `${name} ${look}`.trim(), lit, about: it.step === 'pll' ? lit.stickers!.map(({ piece }) => piece) : LAST_LAYER };
}

/** For each piece of an algorithm what to say. The first one goes with what it's like as a whole. */
const saidWith = ({ idea, parts: [first, ...rest] }: Thoughts) => [idea || first, ...rest];

/** Just as said for the first of two looks: only the edges count. */
function seeingEdges(shape: EdgeShape, isLinedUp = false): Hint {
  const { name, see } = edgeLook(shape);
  return { text: isLinedUp ? `${name}.` : see, lit: EDGES, about: [] };
}

/** From this cube, whichever side it's begun from. `edges`: it's only for those. */
function walkFor(it: Case, alg: Choice, start: string, hold: Hold, { knows, edges = null }: { knows?: Knows; edges?: EdgeShape | null } = {}): Walk {
  const top = topOf(alg);
  // The look is written for the first algorithm. Another one may begin from another side.
  const reading = recognise(start, hold);
  const isReady = 'case' in reading && reading.ways[0].before === top;
  const line = edges ? edgeLook(edges).lineUp : lineUp(it, start, top, hold);
  return algorithmWalk(alg, start, hold, {
    see: edges ? seeingEdges(edges, top > 0) : seeing(it, start, hold, isReady, line), top: line,
    parts: saidWith(thoughtsOf(it, alg, knows)), lit: edges ? EDGES : watched(it, alg.key, hold), after: alg.after,
  });
}

/** One look at the last layer: what there is to see, and how it goes. */
export interface Look { item: ItemId; walk: Walk }

/** The case on this cube, with the algorithm they use for it. Null unless there's one left to do. */
export function wholeLook(state: string, held: Hold, preferred: Preferred, knows?: Knows): Look | null {
  const reading = recognise(state, held);
  if (!('case' in reading)) return null;
  const { case: it, hold } = reading;
  const item = itemOf(it.step, it.id);
  const [alg] = algorithms(it, preferred[item], state, hold);
  return { item, walk: walkFor(it, alg, state, hold, { knows }) };
}

/** The first of two looks: the edges of an OLL, or the corners of a PLL. Null if one is enough. */
function firstLook(state: string, held: Hold): Look | null {
  const reading = recognise(state, held);
  const [first] = twoLook(state, held);
  if (!first || !('case' in reading)) return null;
  const { hold } = reading;
  const it = caseOf(lookCase(first.id));
  const edges = edgesFor(it.id);
  if (!edges && it === reading.case) return null;
  const own = algorithms(it)[0];
  const alg = { ...own, ...afterTop(own, first.before), after: 0 as const };
  if (edges) return { item: itemOf(it.step, it.id), walk: walkFor(it, alg, state, hold, { edges }) };
  return {
    item: itemOf(it.step, it.id),
    walk: algorithmWalk(alg, state, hold, {
      see: { text: first.hint.see, lit: { pieces: LAST_LAYER }, about: [] }, top: lineUp(it, state, first.before, hold), parts: saidWith(thoughtsOf(it, alg)), lit: watched(it, alg.key, hold),
    }),
  };
}

/** The same in two looks, where one isn't known yet: the case for each, and how it goes. */
export function lookByLook(state: string, held: Hold, preferred: Preferred, knows?: Knows): Look[] {
  const whole = wholeLook(state, held, preferred, knows);
  const first = twoLook(state, held).length > 1 && firstLook(state, held);
  if (!whole || !first) return whole ? [whole] : [];
  const { state: next, hold } = endOf(first.walk);
  return [first, ...lookByLook(next, hold, preferred, knows).filter(({ item }) => kindOf(item) === kindOf(first.item))];
}

/** A case as it's met, with the algorithm they use for it. */
export function caseWalk(item: ItemId, preferred?: string, knows?: Knows): Walk {
  const it = caseOf(caseIn(item));
  const start = readyState(it);
  const [alg] = algorithms(it, preferred);
  const edges = edgesFor(it.id);
  return algorithmWalk(alg, start, SOLVING_HOLD, {
    see: edges ? seeingEdges(edges) : seeing(it, start, SOLVING_HOLD), top: '', parts: saidWith(thoughtsOf(it, alg, knows)), lit: watched(it, alg.key, SOLVING_HOLD), after: alg.after, seenFirst: true,
  });
}

/** A case and its algorithm as they're read, with nothing said twice. */
export interface CaseNotes {
  name: string;
  /** What to look for. */
  see: string;
  /** What the algorithm is like as a whole. Empty if there's nothing to say that they'd understand. */
  idea: string;
  /** The turns in the order of the walk, a bracket at a time, and what to think for each. */
  parts: readonly { turns: readonly string[]; thought: string }[];
}

export function caseNotes(item: ItemId, preferred?: string, knows?: Knows): CaseNotes {
  const it = caseOf(caseIn(item));
  const [alg] = algorithms(it, preferred);
  const edges = edgesFor(it.id);
  const { name, see } = edges ? edgeLook(edges) : { name: it.name, see: it.look };
  const { idea, parts } = thoughtsOf(it, alg, knows);
  const pieces = caseWalk(item, preferred, knows).ideas.slice(1).map(({ turns }) => turns.map(({ text }) => text));
  const top = isTop(pieces[0].join(' ')) ? 1 : 0;
  // One that goes by its shape has said that much already.
  const rest = see.startsWith(name) && /^[,.] /.test(see.slice(name.length)) ? see.slice(name.length + 2) : see;
  // Beside its turns, a thought that only names them is one too many.
  const beside = (turns: readonly string[], thought = '') => (thought.replaceAll(/[.,]/g, '') === turns.join(' ') ? '' : thought);
  return { name, see: `${rest[0].toUpperCase()}${rest.slice(1)}`, idea, parts: pieces.map((turns, i) => ({ turns, thought: beside(turns, parts[i - top]) })) };
}

/** The algorithm someone uses for a last-layer case, and how. `goes` are those at this case, oldest first. */
export function waysOf(item: ItemId, goes: readonly Attempt[]): { usual: UsualWay; /** Null until it's clear. */ theirs: string | null } {
  const usual = usualWay(goes, nameOfWay);
  // Turns nobody else uses may have been a detour that happened to work.
  const isTheirs = usual.alg !== null && (usual.times >= OFTEN || caseOf(caseIn(item)).algs.some(({ text }) => text === usual.alg));
  return { usual, theirs: isTheirs ? usual.alg : null };
}
const OFTEN = 2;

/**
 * They chose another algorithm than the one their solves show, and it hasn't stuck yet. It has once it's gone right
 * three times in a row, in practice or in solves. From then on one go the old way is a slip, and two of the last three
 * mean it's the old one again.
 */
export function isChanging(item: ItemId, alg: string, goes: readonly Attempt[]): boolean {
  const name = nameOfWay(alg);
  const { usual } = waysOf(item, goes);
  if (usual.alg === null || usual.alg === name) return false;
  // A go that went wrong, or with the turns in view, was neither way. It ends a row.
  const shown = goes.flatMap((go) => {
    const text = go.alg ?? go.own ?? go.way;
    return !isClean(go) ? [null] : text ? [nameOfWay(text) === name] : [];
  });
  let stuck = false;
  shown.forEach((_, i) => {
    const latest = shown.slice(Math.max(0, i + 1 - IN_A_ROW), i + 1);
    if (latest.filter((one) => one === true).length === IN_A_ROW) stuck = true;
    else if (latest.filter((one) => one === false).length > 1) stuck = false;
  });
  return !stuck;
}

/**
 * For a case they know: an algorithm that's easier than theirs and hasn't stuck yet, or null. That's a listed one that's
 * clearly better, or one they chose themselves. Whoever chose to keep theirs isn't asked again.
 */
export function easierThan(item: ItemId, preferred: string | undefined, goes: readonly Attempt[]): Easier | null {
  const it = caseOf(caseIn(item));
  const { theirs, usual } = waysOf(item, goes);
  if (!theirs) return null;
  const offered = suggestion(it, theirs, usual.turnMs ?? 0);
  if (preferred === undefined) return offered;
  if (!isChanging(item, preferred, goes)) return null;
  return { alg: preferred, why: offered && nameOfWay(offered.alg) === nameOfWay(preferred) ? offered.why : '', taken: true };
}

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
export function drilled(item: ItemId, { alg: index, top, front, from }: ShownWay, preferred: Preferred, knows?: Knows): Walk {
  const it = caseOf(caseIn(item));
  const alg = algorithms(it, preferred[item])[index];
  return walkFor(it, { ...alg, ...afterTop(alg, top) }, from, { up: SOLVING_HOLD.up, front }, { knows, edges: edgesOriented(from) ? null : edgesFor(it.id) });
}

/** The end of an algorithm from here, a bracket at a time. There's nothing to see: it begins in the middle. */
function partWalk(item: ItemId, start: string, hold: Hold, preferred: Preferred): Walk {
  const it = caseOf(caseIn(item));
  const from = bracketIn(item);
  const [alg] = algorithms(it, preferred[itemOf(it.step, it.id)]);
  let now = hold;
  return {
    start, hold, before: [],
    ideas: chunksOf(item, preferred).slice(from).map(({ text }, i) => {
      const turns = readAlg(text, now);
      now = turns.at(-1)!.hold;
      return { text: thoughtsOf(it, alg).parts[from + i] ?? '', look: '', turns, lit: watched(it, alg.key, hold), about: [] };
    }),
  };
}

/** The same for the cube in their hands: lining up the top, and then the pieces that a hand makes in one go, each with one thing to think. */
export function handLesson(item: ItemId, way: ShownWay, preferred: Preferred, knows?: Knows): Walk {
  if (bracketIn(item)) return partWalk(item, way.from, { up: SOLVING_HOLD.up, front: way.front }, preferred);
  const walk = drilled(item, way, preferred, knows);
  const at = walk.ideas.findIndex(({ turns }) => !turns.length);
  const [tops, seen, pieces] = [walk.ideas.slice(0, at), walk.ideas[at], walk.ideas.slice(at + 1)];
  const { idea } = thoughtsOf(caseOf(caseIn(item)), algorithms(caseOf(caseIn(item)), preferred[item])[way.alg], knows);
  return {
    ...walk,
    ideas: [
      ...tops.map((top): Idea => ({ ...top, look: seen.text, text: top.text || seen.text })),
      ...pieces.map((piece): Idea => {
        const text = piece.text || idea || seen.text;
        return { ...piece, look: text === idea ? seen.text : idea || seen.text, text };
      }),
    ],
  };
}
/**
 * Where a PLL takes the pieces, as in the usual picture of it: those that move, and where each of them goes. Lining up
 * the top first or last isn't part of it. `only`: the others don't matter yet.
 */
export function pictureOf({ start, ideas }: Walk, only: readonly string[] = LAST_LAYER): Highlight {
  const isLining = ({ turns }: Idea) => turns.length > 0 && turns.every((step) => step.turns.length > 0 && step.turns.every(({ face }) => face === 'D'));
  const told = ideas.filter(({ turns }) => turns.length);
  const top = isLining(told[0]) ? told[0].turns.flatMap(({ turns }) => turns).reduce((sum, { quarters }) => sum + quarters, 0) : 0;
  const steps = told.slice(top ? 1 : 0, told.length > 1 && isLining(told.at(-1)!) ? -1 : undefined).flatMap(({ turns }) => turns);
  const lined = stateAfter(start, top ? told[0].turns : []);
  const end = stateAfter(lined, steps);
  const pieces = only.filter((piece) => piece.length > 1);
  const moved = ([0, 1, 2, 3] as const).map((quarters) => pieces.flatMap((piece) => {
    const place = placeAfter(placeOf(end, piece), { face: 'D', quarters });
    // It's drawn on the cube as it is, so before the top is lined up.
    return place === placeOf(lined, piece) ? [] : [{ piece, place: placeAfter(place, { face: 'D', quarters: 4 - (top % 4) }) }];
  }));
  // The fewest arrows, and then as many for edges as for corners: that's how the G perms are drawn.
  const isEdge = ({ piece }: { piece: string }) => piece.length < 3;
  const effort = (all: typeof moved[number]) => all.length * 10 + Math.abs(all.length - 2 * all.filter(isEdge).length);
  const goals = moved.reduce((best, one) => (effort(one) < effort(best) ? one : best));
  return { pieces: ['D', ...goals.map(({ piece }) => piece)], quiet: LAST_LAYER, goals, asPicture: true };
}
/** What it was called while it still said what every single turn does. */
export const drillLesson = handLesson;

/** Only the top still has to be turned. Null if that isn't so. */
export function lastTurn(state: string, hold: Hold): Walk | null {
  const turn = [hold.up, `${hold.up}2`, `${hold.up}'`].find((one) => isSolved(applyTurns(state, one)));
  if (!turn) return null;
  return { start: state, hold, before: [], ideas: [{ text: 'Only the top is left.', look: '', turns: written(hold, turn), lit: { pieces: LAST_LAYER }, about: [] }] };
}

/** What to keep in colour while a case is practised, from the cube it starts with. Null is everything: a last layer has to be known as it is. */
export function lastLayerLight(item: ItemId, _start: string): Highlight | null {
  return kindOf(item) === 'oll' && edgesFor(caseIn(item)) ? EDGES : null;
}

/** The case on this cube, and what to say about it before its turns. `item`: what's practised, if that's only the first of two looks. */
export function lastLayerPlan(state: string, hold: Hold, preferred: Preferred, item?: ItemId): Plan | null {
  if (item && bracketIn(item)) {
    const walk = partWalk(item, state, SOLVING_HOLD, preferred);
    return { walk, hints: [walk.ideas[0]] };
  }
  const isFirst = item && lastLayerLight(item, state) && !edgesOriented(state);
  const look = isFirst ? firstLook(state, hold) : wholeLook(state, hold, preferred);
  if (!look) return null;
  return { walk: look.walk, hints: [look.walk.ideas[0]] };
}
