import { type AlgStep, type Hold, SOLVING_HOLD, readAlg } from '../cube/hold';
import { FACELETS, SOLVED, applyTurn } from '../cube/state';
import type { Chunk, Written } from './algs';
import { PAIRS, heldFacelets } from './effects';
import { CORNERS } from './top';

/** One small piece of an algorithm, for someone who's making its turns. */
export interface ToldChunk {
  text: string;
  /** What to call it: "(R U R' U') sexy move", or how it feels: "(R U' R') up, right, down". */
  pattern: string;
  /** What it's for: the same as one before it, the way back from it, or what it does to the finished pairs. */
  goal: string;
  /** What each turn does. */
  turns: string[];
}

/** What the hand does, as it looks from the front: once clockwise, and the other way. */
const HANDS: Record<string, [what: string, clockwise: string, back: string]> = {
  R: ['Right side', 'up', 'down'], L: ['Left side', 'down', 'up'], M: ['Middle', 'down', 'up'],
  U: ['Top', 'to the left', 'to the right'], D: ['Bottom', 'to the right', 'to the left'], E: ['Middle layer', 'to the right', 'to the left'],
  F: ['Front', 'to the right', 'to the left'], B: ['Back', 'to the left', 'to the right'], S: ['Middle', 'to the right', 'to the left'],
  r: ['Right two layers', 'up', 'down'], l: ['Left two layers', 'down', 'up'],
  u: ['Top two layers', 'to the left', 'to the right'], d: ['Bottom two layers', 'to the right', 'to the left'],
  f: ['Front two layers', 'to the right', 'to the left'], b: ['Back two layers', 'to the left', 'to the right'],
};
const WHOLE: Record<string, string> = {
  x: 'Roll the whole cube back', "x'": 'Roll the whole cube toward you', x2: 'Roll the whole cube over',
  y: 'Bring the right side to the front', "y'": 'Bring the left side to the front', y2: 'Bring the back to the front',
  z: 'Tip the whole cube to the right', "z'": 'Tip the whole cube to the left', z2: 'Turn the whole cube over sideways',
};

/** The same in one word or two, to say along while turning. */
const BEATS: Record<string, [clockwise: string, back: string]> = {
  R: ['up', 'down'], L: ['down', 'up'], U: ['left', 'right'], M: ['middle down', 'middle up'],
  F: ['front right', 'front left'], B: ['back left', 'back right'], D: ['bottom right', 'bottom left'], S: ['middle right', 'middle left'],
  r: ['wide up', 'wide down'], l: ['wide down', 'wide up'], f: ['wide right', 'wide left'],
};
/** More than this at once is a sentence, not a beat. */
const MOST_BEATS = 4;

const isWhole = (text: string) => /^[xyz]/.test(text);
/** "Right side up", "Top twice". */
function hand(text: string): string {
  const way = text.replace("2'", '2');
  if (isWhole(text)) return WHOLE[way];
  const [what, clockwise, back] = HANDS[text[0]];
  return `${what} ${way.endsWith('2') ? 'twice' : way.endsWith("'") ? back : clockwise}`;
}

const list = (items: readonly string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** "The front-right pair", "both right pairs", "all four pairs". Once the whole cube was turned, they aren't where their names say. */
function pairsText(pairs: readonly number[], isNamed: boolean): string {
  if (pairs.length === 4) return 'all four pairs';
  if (!isNamed) return pairs.length > 1 ? `${['two', 'three'][pairs.length - 2]} pairs` : 'one pair';
  const names = pairs.map((pair) => CORNERS[pair]);
  if (names.length < 2) return `the ${names[0]} pair`;
  const shared = names.length === 2 && names[0].split('-').find((word) => names[1].split('-').includes(word));
  return shared ? `both ${shared} pairs` : `the ${list(names)} pairs`;
}
const many = (pairs: readonly number[], one: string, more: string) => (pairs.length > 1 ? more : one);

/** Where a finished pair is: in its slot, on top in one piece, elsewhere in one piece, or taken apart. */
type Place = 'home' | 'up' | 'whole' | 'apart';
type Sticker = { position: readonly number[]; normal: readonly number[]; colour: string };

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);

/** The cube as whoever turns it sees it. */
class Seen {
  private state = SOLVED;
  hold: Hold = SOLVING_HOLD;
  // Only turning the whole cube moves the solver's view. After r or M the pairs really have moved.
  private view: Hold = SOLVING_HOLD;
  get isTurned(): boolean { return this.view.up !== SOLVING_HOLD.up || this.view.front !== SOLVING_HOLD.front; }

  turn(step: AlgStep): void {
    this.state = step.turns.reduce(applyTurn, this.state);
    this.hold = step.hold;
    if (isWhole(step.text)) this.view = readAlg(step.text, this.view)[0].hold;
  }

  places(): Place[] {
    const [now, home] = [heldFacelets(this.hold), heldFacelets(this.view)];
    const stickers = now.map((facelet, i): Sticker => ({ ...FACELETS[i], colour: this.state[facelet] }));
    const pieces = new Map<string, Sticker[]>();
    for (const sticker of stickers) pieces.set(sticker.position.join(), [...pieces.get(sticker.position.join()) ?? [], sticker]);
    const find = (colours: readonly string[]) => [...pieces.values()].find((piece) => piece.length === colours.length && piece.every(({ colour }) => colours.includes(colour)))!;
    return PAIRS.map((pair) => {
      if (pair.every((facelet) => stickers[home.indexOf(facelet)].colour === SOLVED[facelet])) return 'home';
      const colours = [...new Set(pair.map((facelet) => SOLVED[facelet]))];
      const corner = find(colours);
      const edge = find(colours.filter((colour) => colour !== 'U'));
      const [a, b] = [corner[0].position, edge[0].position];
      const isBlock = a.reduce((sum, v, axis) => sum + Math.abs(v - b[axis]), 0) === 1
        && edge.every(({ colour, normal }) => same(corner.find((one) => one.colour === colour)!.normal, normal));
      return !isBlock ? 'apart' : a[1] === 1 && b[1] === 1 ? 'up' : 'whole';
    });
  }
}

const pick = (before: readonly Place[], after: readonly Place[], test: (was: Place, is: Place) => boolean) =>
  before.flatMap((was, pair) => (test(was, after[pair]) ? [pair] : []));

/** What a turn does to the pairs, the most telling thing first. Empty if that's nothing to see. */
function effect(text: string, before: readonly Place[], after: readonly Place[], isNamed: boolean): string {
  const named = (pairs: readonly number[]) => pairsText(pairs, isNamed);
  const back = pick(before, after, (was, is) => was !== 'home' && is === 'home');
  if (back.length && after.every((place) => place === 'home')) return `${named(back)} ${many(back, 'drops', 'drop')} back in`;
  const stays = pick(before, after, (was, is) => was === 'up' && is === 'up');
  if (/^[Uu]/.test(text)) return stays.length ? `${named(stays)} ${many(stays, 'rides', 'ride')} along on top` : '';
  const up = pick(before, after, (was, is) => was !== 'up' && is === 'up');
  if (up.length) return `${named(up)} ${many(up, 'comes', 'come')} up`;
  const apart = pick(before, after, (was, is) => was !== 'apart' && is === 'apart');
  if (apart.length) return `${named(apart)} ${many(apart, 'comes', 'come')} apart`;
  const met = pick(before, after, (was, is) => was === 'apart' && is !== 'apart');
  if (met.length) return `${named(met)} ${many(met, 'is', 'are')} together again`;
  if (back.length) return stays.length ? `it goes back without ${named(stays)}` : `${named(back)} ${many(back, 'is', 'are')} back in`;
  const down = pick(before, after, (was, is) => was === 'up' && is !== 'up');
  if (down.length) return `${named(down)} ${many(down, 'goes', 'go')} down again`;
  return '';
}

const capital = (text: string) => text && `${text[0].toUpperCase()}${text.slice(1)}`;
const words = (text: string) => text.split(' ');
const inverse = (text: string) => words(text).reverse().map((word) => (word.endsWith("'") ? word.slice(0, -1) : word.endsWith('2') ? word : `${word}'`)).join(' ');
const isTop = (word: string) => /^U/.test(word);

/** "up, left, down", or nothing if that's no help. */
function beats(turns: readonly string[]): string {
  // With both hands at it, "up" could be either.
  const isBoth = turns.some((turn) => /^[Rr]/.test(turn)) && turns.some((turn) => /^[Ll]/.test(turn));
  if (turns.length < 2 || turns.length > MOST_BEATS || isBoth || !turns.every((turn) => BEATS[turn[0]])) return '';
  return turns.map((turn) => {
    const [clockwise, back] = BEATS[turn[0]];
    if (!turn.includes('2')) return turn.endsWith("'") ? back : clockwise;
    // Half a turn ends up in the same place either way.
    return { U: 'top twice', R: 'flip', L: 'flip' }[turn[0]] ?? `${clockwise.split(' ').slice(0, -1).join(' ')} flip`;
  }).join(', ');
}

/** Pieces small enough to remember. A long run without a name of its own falls apart after its top turns: (M2 U) (M U2) (M' U) M2. */
export function patterns(chunks: Written['chunks']): Chunk[] {
  return chunks.flatMap((chunk) => {
    const turns = words(chunk.text);
    if (chunk.name || turns.length <= MOST_BEATS) return [chunk];
    const parts: string[][] = [[]];
    turns.forEach((turn, i) => {
      const part = parts.at(-1)!;
      part.push(turn);
      if (i < turns.length - 1 && ((part.length > 1 && isTop(turn)) || part.length === MOST_BEATS)) parts.push([]);
    });
    return parts.map((part): Chunk => ({ text: part.join(' '), name: null }));
  });
}

/** How it goes with the pieces before it, which is what makes it easy to remember. */
function relation(texts: readonly string[], at: number): string {
  const [text, before] = [texts[at], texts[at - 1]];
  const turns = words(text);
  if (text === before) return 'the same again';
  if (turns.length > 1 && texts.slice(0, at).includes(text)) return 'the same as before';
  const [top, topBefore] = [turns.at(-1)!, before ? words(before).at(-1)! : ''];
  if (turns.length > 1 && isTop(top) && isTop(topBefore) && words(before).slice(0, -1).join(' ') === turns.slice(0, -1).join(' ')) {
    return `the same, but the top goes ${top === 'U2' ? 'twice' : topBefore === 'U2' ? 'once' : 'the other way'}`;
  }
  const undone = texts.slice(0, at).lastIndexOf(inverse(text));
  if (undone < 0) return '';
  return turns.length > 1 ? `the way back from (${texts[undone]})` : undone === 0 ? 'undo the first turn' : '';
}

/**
 * An algorithm in small patterns, and turn by turn, by what can be watched: the finished pairs come out and go
 * back, and that's what moves the last layer. Sides are named as they're held.
 */
export function tellAlgorithm({ chunks }: Pick<Written, 'chunks'>): ToldChunk[] {
  const cube = new Seen();
  let now = cube.places();
  const parts = patterns(chunks);
  const texts = parts.map(({ text }) => text);
  return parts.map(({ text, name }, at) => {
    const [before, wasNamed] = [now, !cube.isTurned];
    const steps = readAlg(text, cube.hold);
    const turns = steps.map((step) => {
      const was = now;
      cube.turn(step);
      now = cube.places();
      const did = isWhole(step.text) ? '' : effect(step.text, was, now, !cube.isTurned);
      return `${hand(step.text)}${did && `: ${did}`}.`;
    });
    const isNamed = wasNamed && !cube.isTurned;
    const out = pick(before, now, (was, is) => was === 'home' && is !== 'home');
    const back = pick(before, now, (was, is) => was !== 'home' && is === 'home');
    const did = [out.length && `${pairsText(out, isNamed)} ${many(out, 'comes', 'come')} out`, back.length && `${pairsText(back, isNamed)} ${many(back, 'goes', 'go')} back in`]
      .filter(Boolean).join(', ');
    const like = relation(texts, at);
    const goal = steps.length < 2 && !like ? '' : [like, did].filter(Boolean).join(': ');
    const called = name ?? beats(words(text));
    return { text, pattern: steps.length < 2 ? '' : `(${text})${called && ` ${called}`}`, goal: goal && `${capital(goal)}.`, turns };
  });
}
