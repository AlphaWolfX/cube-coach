import { type AlgStep, type Hold, OPPOSITE, readAlg } from '../cube/hold';
import type { Face, Turn } from '../cube/state';
import { type CaseId, caseOf } from './cases';
import { recognise } from './recognise';
import { FRONTS } from './top';
import { type EdgeShape, lookCase, twoLook } from './twolook';

/** How far turns follow an algorithm that fits the cube, and where they leave it. */
export interface Track {
  /** What the algorithm is for: the whole case, or the first of two looks. */
  id: CaseId | EdgeShape;
  /** The place in the turns where they leave it, and where what they had right ended. Null as long as they don't leave it. */
  at: number | null;
  right: number | null;
  /** What was turned there and what should have been, as it's written. Null unless both are sure. */
  turned: string | null;
  should: string | null;
}

/** Turns of two opposite sides after each other. Their order means nothing. */
interface Group { sides: Partial<Record<Face, number>>; /** Places in the turns. */ from: number; to: number }

/** Without what was undone again. */
function grouped(turns: readonly Turn[]): Group[] {
  const groups: Group[] = [];
  turns.forEach(({ face, quarters }, i) => {
    let last = groups.at(-1);
    if (!last || !(face in last.sides || OPPOSITE[face] in last.sides)) groups.push(last = { sides: {}, from: i, to: i });
    last.to = i;
    last.sides[face] = ((last.sides[face] ?? 0) + quarters) % 4;
    if (Object.values(last.sides).every((q) => q === 0)) groups.pop();
  });
  return groups;
}

const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];
const isSame = (a: Group | undefined, b: Group | undefined) => !!a && !!b && FACES.every((face) => (a.sides[face] ?? 0) === (b.sides[face] ?? 0));
const facesOf = ({ sides }: Group) => FACES.filter((face) => sides[face]);

interface Known { id: Track['id']; text: string; hold: Hold; steps: AlgStep[]; stepOf: number[]; groups: Group[] }
const read = new Map<string, Omit<Known, 'id'>>();
function known(id: Track['id'], text: string, hold: Hold): Known {
  const key = `${hold.front} ${text}`;
  let found = read.get(key);
  if (!found) {
    const steps = readAlg(text, hold);
    found = { text, hold, steps, stepOf: steps.flatMap(({ turns }, i) => turns.map(() => i)), groups: grouped(steps.flatMap(({ turns }) => turns)) };
    read.set(key, found);
  }
  return { id, ...found };
}

let latest: { state: string; ways: Known[] } | null = null;
/**
 * Every algorithm that works on this cube without a top turn first, from all four sides: for the case, and for the
 * first of two looks. A solve asks about one cube again after every turn.
 */
function fitting(state: string): Known[] {
  if (latest?.state === state) return latest.ways;
  const ways = FRONTS.flatMap((hold) => {
    const reading = recognise(state, hold);
    if (!('case' in reading)) return [];
    const ways = reading.ways.filter(({ before }) => !before).map(({ alg }) => known(reading.case.id, alg.text, hold));
    const looks = twoLook(state, hold);
    return looks.length === 2 && !looks[0].before ? [...ways, known(looks[0].id, looks[0].alg.text, hold)] : ways;
  });
  latest = { state, ways };
  return ways;
}

const AMOUNTS = ['', '2', "'"];
/** The one step of an algorithm a group stands for, how the cube is held for it, and what these turns are called there. */
function naming(way: Known, group: Group, made: Group): Pick<Track, 'turned' | 'should'> {
  const step = way.stepOf[group.from];
  const nothing = { turned: null, should: null };
  if (way.stepOf[group.to] !== step) return nothing;
  const hold = way.steps[step - 1]?.hold ?? way.hold;
  const should = way.steps[step].text;
  const [face, ...more] = facesOf(made);
  // The other side the other way might be a wide turn, and only the hands know.
  if (!more.length && facesOf(group).every((one) => one === OPPOSITE[face])) return nothing;
  const same = should[0];
  const turned = [same, 'U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S'].flatMap((name) => AMOUNTS.map((amount) => name + amount))
    .find((text) => isSame(made, grouped(readAlg(text, hold)[0].turns)[0]));
  return turned && turned !== should ? { turned, should } : nothing;
}

/** Fewer movements than this in common, before and after the slip, could be chance. */
const SURE = 5;
const AFTER = 3;

/**
 * Compares turns with every algorithm that would have been right for this cube. Null if they're like none of them.
 * `theirs` are the algorithms they use, for when more than one would do.
 */
export function trackOf(state: string, turns: readonly Turn[], theirs: readonly string[] = []): Track | null {
  const made = grouped(turns);
  if (!made.length) return null;
  let best: { way: Known; at: number; score: number }[] = [];
  let top = 0;
  for (const way of fitting(state)) {
    const { groups } = way;
    let at = 0;
    while (at < made.length && isSame(made[at], groups[at])) at++;
    const more = (from: number, to: number) => {
      let same = 0;
      while (same < AFTER && isSame(made[from + same], groups[to + same])) same++;
      return same;
    };
    // Whole, or still on the way through it.
    const isOn = at === made.length || (at === made.length - 1 && !!groups[at] && facesOf(made[at]).every((face) => face in groups[at].sides));
    const score = isOn ? 100 + at : at + Math.max(more(at + 1, at + 1), more(at, at + 1), more(at + 1, at));
    if (score > top) [best, top] = [[], score];
    if (score === top) best.push({ way, at: isOn ? -1 : at, score });
  }
  if (top < SURE) return null;
  const own = best.filter(({ way }) => theirs.includes(way.text));
  if (own.length) best = own;
  const [{ way, at }] = best;
  const { id } = way;
  if (at < 0) return { id, at: null, right: null, turned: null, should: null };
  // It's the last of the turns that makes it wrong: the second R of an R2 that should have been one.
  const wrong = made[at];
  const isMore = !!way.groups[at] && facesOf(wrong).every((face) => face in way.groups[at].sides);
  const place = isMore ? wrong.to : wrong.from;
  const isClear = !!way.groups[at] && best.every((one) => one.at === at && isSame(one.way.groups[at], way.groups[at]));
  return { id, at: place, right: at ? made[at - 1].to + 1 : 0, ...(isClear ? naming(way, way.groups[at], wrong) : { turned: null, should: null }) };
}

/** What to call it in a sentence. */
export const trackName = (id: Track['id']): string => (caseOf(lookCase(id)).step === 'pll' ? `the ${caseOf(lookCase(id)).name} perm` : 'OLL');
