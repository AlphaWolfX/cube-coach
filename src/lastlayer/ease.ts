import { type AlgStep, type Hold, readAlg } from '../cube/hold';
import { type Turn, formatTurn } from '../cube/state';
import { type Written, readChunks } from './algs';
import { FRONTS } from './top';
import { TOP, core } from './turns';

/**
 * How an algorithm lies in the hands of a right-hander. The right hand can twist only so far, so turns of the
 * right side carry it up or down, and somewhere it may have to let go: a regrip.
 */
export interface Ease {
  /** What it takes, where one easy quarter turn is 1. Times the solver's own pace it's a time. */
  effort: number;
  /** Turns as a person counts them. */
  moves: number;
  regrips: number;
  /** Times the whole cube is turned on the way. */
  rotations: number;
  /** Turns of the back. */
  back: number;
  half: number;
  /** Which part of the turns are the right side and the top, where the fingers already are. */
  handy: number;
}

/** One way to do the next turns: what it costs, and how far the right hand is twisted then. 0 is at rest. */
interface Reach { cost: number; twist: number; regrips: number }

const COST: Record<string, number> = {
  R: 1, U: 1, r: 1.15, L: 1.3, l: 1.45, D: 1.3, F: 1.35, f: 1.6, M: 1.7, u: 1.7, d: 1.7, B: 2.4, b: 2.6, S: 2.4, E: 2.6,
};
/** A half turn of these is one longer movement. The others take two. */
const SMOOTH = 'RrULlM';
const [HALF, TWICE] = [1.45, 1.8];
/** The middle flicks up more easily than down. */
const PUSHED_DOWN = 0.2;
const REGRIP = 1.1;
/** Twisted as far as it goes, for a turn of the right side and for one of the top. */
const STRETCHED = 0.4;
const OUT_OF_REACH = 0.6;
const FAR = 2;
/** The front is out of reach of the index finger while the thumb points away. */
const FRONT_ABOVE = 0.4;
const ROTATION = 2;
/** Before the first turn there's time for it: it's part of picking the cube up. */
const FIRST_ROTATION = 0.6;
/** Pieces the hands know already run as one movement. */
const FLOW = 0.9;
/** Any of these can be taken up while looking. */
const STARTS = [0, 1, -1];

const part = (text: string) => ({ name: text[0], amount: text.endsWith('2') ? 2 : text.endsWith("'") ? -1 : 1 });
const isRotation = (text: string) => /^[xyz]/.test(text);

/** Every sensible way for the hand to make one turn. */
function reaches(text: string, twist: number): Reach[] {
  const { name, amount } = part(text);
  const cost = COST[name] * (amount !== 2 ? 1 : SMOOTH.includes(name) ? HALF : TWICE) + (text === 'M' ? PUSHED_DOWN : 0);
  if (name !== 'R' && name !== 'r') {
    const far = name === 'U' && Math.abs(twist) === FAR ? OUT_OF_REACH : name === 'F' && twist > 0 ? FRONT_ABOVE : 0;
    return [{ cost: cost + far, twist, regrips: 0 }];
  }
  return (amount === 2 ? [2, -2] : [amount]).flatMap((by) => [0, 1].flatMap((regrips): Reach[] => {
    // After letting go, the hand comes from the side that leaves it at rest.
    const to = regrips ? 0 : twist + by;
    return Math.abs(to) > FAR ? [] : [{ cost: cost + REGRIP * regrips + (Math.abs(to) === FAR ? STRETCHED : 0), twist: to, regrips }];
  }));
}

const least = <T extends { cost: number }>(list: readonly T[]): T => list.reduce((best, one) => (one.cost < best.cost ? one : best));

/** How an algorithm lies in the hands. */
export function easeOf({ chunks, moves }: Pick<Written, 'chunks' | 'moves'>): Ease {
  let hands: Reach[] = STARTS.map((twist) => ({ cost: 0, twist, regrips: 0 }));
  const texts = chunks.flatMap(({ text, name }) => text.split(' ').map((turn) => ({ turn, flow: name ? FLOW : 1 })));
  const last = texts.findLastIndex(({ turn }) => !isRotation(turn));
  const first = texts.findIndex(({ turn }) => !isRotation(turn));
  let rotations = 0;
  texts.forEach(({ turn, flow }, i) => {
    if (isRotation(turn)) {
      if (i < last) hands = hands.map((hand) => ({ ...hand, cost: hand.cost + (i < first ? FIRST_ROTATION : ROTATION) }));
      if (i > first && i < last) rotations++;
      return;
    }
    const next = new Map<number, Reach>();
    for (const hand of hands) {
      for (const { cost, twist, regrips } of reaches(turn, hand.twist)) {
        const reached = { cost: hand.cost + cost * flow, twist, regrips: hand.regrips + regrips };
        if (reached.cost < (next.get(twist)?.cost ?? Infinity)) next.set(twist, reached);
      }
    }
    hands = [...next.values()];
  });
  const { cost, regrips } = least(hands);
  const turns = texts.map(({ turn }) => turn).filter((turn) => !isRotation(turn));
  const count = (which: RegExp) => turns.filter((turn) => which.test(turn)).length;
  return { effort: cost, moves, regrips, rotations, back: count(/^[Bb]/), half: count(/2/), handy: count(/^[RrU]/) / Math.max(1, turns.length) };
}

const NAMES = Object.keys(COST).flatMap((name) => ['', '2', "'"].map((amount) => name + amount));
const ROTATIONS = ['x', "x'", 'y', "y'"];
const holdKey = ({ up, front }: Hold) => up + front;
/** A half turn is the same whichever way round. */
const turnsKey = (turns: readonly Turn[]) => turns.map(formatTurn).sort().join(' ');
const named = new Map<string, Map<string, AlgStep[]>>();
/** By what the cube reports: every way to name it while it's held like this. */
function namesFor(hold: Hold): Map<string, AlgStep[]> {
  let names = named.get(holdKey(hold));
  if (!names) {
    named.set(holdKey(hold), names = new Map());
    for (const [step] of NAMES.map((name) => readAlg(name, hold))) names.set(turnsKey(step.turns), [...names.get(turnsKey(step.turns)) ?? [], step]);
  }
  return names;
}

interface Path extends Reach { hold: Hold; texts: readonly string[] }
/** Nobody writes a wide turn for a plain one unless it's clearly easier, least of all one on the left. */
const strange = (text: string) => (/^[RLUDFB]/.test(text) ? 0 : /^[rfM]/.test(text) ? 0.5 : 1.2);

const TIPPED = 1;
const CLOSE = 1e-6;
/** Of two that are as easy it's always the same one, whichever side the turns were done from. */
const easier = (a: Path, b: Path): Path => {
  const by = a.cost - b.cost;
  return by > CLOSE || (by > -CLOSE && a.texts.join(' ') > b.texts.join(' ')) ? b : a;
};

/**
 * Turns the cube reported, in cube names, as they're best held: it can't tell `r` from `L`, or say that the whole cube
 * was turned. Turns of the top at either end are left out.
 */
export function easiestWay(turns: readonly Turn[]): Written {
  const groups: Turn[][] = [];
  const axis = ({ face }: Turn) => ['UD', 'RL', 'FB'].findIndex((sides) => sides.includes(face));
  for (const turn of core(turns)) {
    const last = groups.at(-1);
    if (last && axis(last[0]) === axis(turn)) last.push(turn);
    else groups.push([turn]);
  }
  let paths: Path[] = FRONTS.flatMap((hold) => STARTS.map((twist) => ({ cost: 0, twist, regrips: 0, hold, texts: [] })));
  const keep = (list: readonly Path[]): Path[] => {
    const best = new Map<string, Path>();
    for (const path of list) {
      const key = holdKey(path.hold) + path.twist;
      const other = best.get(key);
      best.set(key, other ? easier(other, path) : path);
    }
    return [...best.values()];
  };
  const make = (from: readonly Path[], made: readonly Turn[]): Path[] => keep(from.flatMap((path) =>
    (namesFor(path.hold).get(turnsKey(made)) ?? []).flatMap(({ text, hold }) => reaches(text, path.twist).map((reach) => (
      { cost: path.cost + reach.cost + strange(text), twist: reach.twist, regrips: path.regrips + reach.regrips, hold, texts: [...path.texts, text] })))));

  groups.forEach((group, i) => {
    const turned = paths.flatMap((path) => ROTATIONS.map((text): Path => (
      { ...path, cost: path.cost + (i ? ROTATION : FIRST_ROTATION), hold: readAlg(text, path.hold)[0].hold, texts: [...path.texts, text] })));
    const from = keep([...paths, ...turned]);
    const [one, other] = group;
    // The two sides of a slice may have been turned as one, or one after the other.
    paths = !other ? make(from, group) : keep([...make(from, group), ...make(make(from, [one]), [other]), ...make(make(from, [other]), [one])]);
  });
  // Whoever tips the cube with a wide turn tips it back with another.
  paths = paths.map((path) => (path.hold.up === TOP ? path : { ...path, cost: path.cost + TIPPED }));
  return readChunks(paths.reduce(easier).texts.join(' '));
}
