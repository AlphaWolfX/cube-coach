import type { AlgStep } from '../cube/hold';
import { applyTurns, formatTurns } from '../cube/state';
import { TRIGGERS } from '../cube/triggers';
import { crossDone } from '../f2l';
import { type Idea, type Walk, turnsIn } from './walk';

/**
 * The only place where turns are cut into patterns: small enough to keep in mind, and what the hand does in one go.
 * The voice, a solve, practice and the review all give the same ones: a place in all the turns of a walk.
 */
export interface Bite { from: number; to: number }

/** What someone can keep in mind while turning. */
const MOST_AT_ONCE = 5;
const BITE = 4;
const MOST_EDGE_TURNS = 3;

/** For this step of a solve. */
export const bitesFor = (step: 'cross' | 'f2l' | 'oll' | 'pll', walk: Walk): Bite[] =>
  (step === 'cross' ? edgesOf(walk) : step === 'f2l' ? insertsOf(walk) : bitesOf(walk));

/** Turns that everyone knows by one name, with that name. */
const SAID = TRIGGERS.filter(({ said }) => said).map(({ turns, name }) => ({ turns: turns.split(' '), name }));
/** What there is to keep in mind: turns, and names for a few at once. */
function wordsFor(texts: readonly string[]): string[] {
  for (let at = 0; at < texts.length; at++) {
    const known = SAID.find(({ turns }) => turns.every((text, k) => texts[at + k] === text));
    if (known) return [...texts.slice(0, at).map(spokenTurn), known.name, ...wordsFor(texts.slice(at + known.turns.length))];
  }
  return texts.map(spokenTurn);
}
/** Turns as they're read out: "F, sexy move, F prime". */
export const spokenTurns = (texts: readonly string[]): string => wordsFor(texts).join(', ');

/** The turns of a walk, a pattern at a time, as places in all of them. */
export function bitesOf(walk: Walk): Bite[] {
  const patterns: AlgStep[][] = [];
  for (const { turns, joins } of walk.ideas) {
    if (joins && patterns.length) patterns.at(-1)!.push(...turns);
    else if (turns.length) patterns.push([...turns]);
  }
  const isShort = (...parts: AlgStep[][]) => wordsFor(parts.flat().map(({ text }) => text)).length <= MOST_AT_ONCE;
  // Turning the top or the whole cube first isn't worth a stop.
  while (patterns.length > 1 && patterns[0].length === 1 && isShort(patterns[0], patterns[1])) patterns.splice(0, 2, [...patterns[0], ...patterns[1]]);
  let from = walk.before.length;
  return patterns.flatMap((pattern) => {
    const { length } = pattern;
    const parts = isShort(pattern) ? 1 : Math.ceil(length / BITE);
    return Array.from({ length: parts }, (_, i) => Math.round(((i + 1) * length) / parts) - Math.round((i * length) / parts));
  }).map((length) => ({ from, to: (from += length) }));
}

/** For the cross: one edge at a time, or two if that's quick. */
function edgesOf(walk: Walk): Bite[] {
  return bitesOf(walk).reduce<Bite[]>((all, bite) => {
    const last = all.at(-1);
    return last && bite.to - last.from <= MOST_EDGE_TURNS ? [...all.slice(0, -1), { from: last.from, to: bite.to }] : [...all, bite];
  }, []);
}

/** For a pair: the hand opens a side and closes it again in one go, with the turn of the top before it. */
function insertsOf(walk: Walk): Bite[] {
  const steps = turnsIn(walk);
  const bites: Bite[] = [];
  let [state, from] = [walk.start, 0];
  steps.forEach(({ text, turns }, i) => {
    // Halfway through a double turn the side can be closed as well: it's closed and opened again in one.
    const isShut = turns.length === 1 && turns[0].quarters === 2 && crossDone(applyTurns(state, formatTurns([{ ...turns[0], quarters: 1 }]))) && !crossDone(state);
    state = applyTurns(state, formatTurns(turns));
    const isOver = i === steps.length - 1 || isShut || (crossDone(state) && !/^[Uxyz]/.test(text));
    if (isOver || wordsFor(steps.slice(from, i + 1).map((step) => step.text)).length === MOST_AT_ONCE) {
      bites.push({ from, to: i + 1 });
      from = i + 1;
    }
  });
  return bites;
}

/** The idea behind the pattern that's due after this many turns. Before the first one, that's all of it in one breath, if there is such a line. */
export function hintIn({ ideas, before, recap }: Walk, done: number): Pick<Idea, 'text' | 'lit'> {
  if (recap && done <= before.length) return { text: recap, lit: ideas[0].lit };
  let [count, idea] = [before.length, ideas[0]];
  for (const one of ideas) {
    if (count > done && idea.text) break;
    // Lining up the top, or turning the whole cube, isn't one.
    if (one.text && one.look && !one.joins) idea = one;
    count += one.turns.length;
  }
  return idea;
}

/** What the very next turn does, where every turn has its own idea. */
export function ideaAt({ ideas, before }: Walk, done: number): Idea {
  let count = before.length;
  return ideas.find(({ turns }) => (count += turns.length) > done) ?? ideas.at(-1)!;
}

/** Turning the whole cube. */
const WHOLE: Record<string, string> = {
  x: 'roll it away', "x'": 'roll it toward you', x2: 'roll it over',
  y: 'right side to the front', "y'": 'left side to the front', y2: 'back to the front',
  z: 'tip it to the right', "z'": 'tip it to the left', z2: 'turn it upside down',
};

/** A turn as it's said: R prime, wide R, U two. */
export function spokenTurn(text: AlgStep['text']): string {
  const [turn, half, prime] = [text.replace(/w/, ''), text.includes('2'), /['′]/.test(text)];
  const letter = turn[0];
  if (/[xyz]/.test(letter)) return WHOLE[`${letter}${half ? '2' : prime ? "'" : ''}`];
  const isWide = text.includes('w') || /[rludfb]/.test(letter);
  return `${isWide ? 'wide ' : ''}${letter.toUpperCase()}${half ? ' two' : prime ? ' prime' : ''}`;
}

/** What a pattern is about and then its turns. Only the first thing about it, or it's too long to wait for, and nothing if that only names the turns. */
export function spokenBite(idea: string, texts: readonly string[]): string {
  const turns = `${spokenTurns(texts)}.`;
  const [first] = spokenText(idea).split(/(?<=\.) /);
  const plain = (words: string) => words.toLowerCase().replaceAll(/[,.]/g, '');
  return !first || plain(first).includes(plain(turns)) ? turns : `${first} ${turns}`;
}

/** A sentence for the ear: turns as they're said, and nothing that's only for the eye. */
export const spokenText = (text: string): string =>
  text.replaceAll(/[()]/g, '').replaceAll(/\b([A-Z])([a-d]) perm/g, (_, one: string, two: string) => `${one} ${two.toUpperCase()} perm`).replaceAll(/(\p{L})-(?=\p{L})/gu, '$1 ').replaceAll(/\b[URFDLBMrlfb]w?(?:2['′]?|['′])(?![\p{L}])/gu, spokenTurn);
