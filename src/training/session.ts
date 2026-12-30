import { blindItem, blindLevel } from './blind';
import { dayOf } from './days';
import { recall } from './fsrs';
import { type Skill, type SkillState, skillsOf } from './skill';
import { ENOUGH_SOLVES, type Spot, type WeakSpot, itemTarget, median, weakSpots } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type Kind, type SolveReport, isLastLayer, kindOf } from './types';

/** One part of a session: what to do, for how long, and one sentence on why, or none. */
export interface SessionPart {
  part: 'review' | 'weak' | 'new' | 'solves';
  items: readonly ItemId[];
  goes: number;
  seconds: number;
  why: string;
  spot?: Spot;
}

export interface SessionInput {
  minutes: number;
  now: string | number | Date;
  /** In learning order. */
  catalogue: readonly CatalogueItem[];
  /** Every go so far, those from solves included. */
  attempts: readonly Attempt[];
  reports: readonly SolveReport[];
  /** The solve time being aimed for next, such as 45 seconds. */
  goalMs: number;
  /** Cases the solver says they already know. Each is checked once before it's believed. */
  knows?: ReadonlySet<ItemId>;
  /** Weak spots worked on before, oldest first. */
  spots?: readonly { spot: Spot; at: string }[];
  /** Usual seconds for one go, set-up included, once measured. */
  secondsPerGo?: (kind: Kind) => number | null;
}

export const SESSION_MINUTES = 10;
/** Shorter than this, there's only time for reviews and a solve. */
const WEAK_FROM = 4;
/** Longer than this, there's time for something new too. */
const NEW_FROM = 8;
const MOST_REVIEWS = 6;
const SECONDS: Record<Kind, number> = { cross: 20, f2l: 20, oll: 25, pll: 25, look: 45 };
const SOLVE_SECONDS = 90;
/** Following a scramble and looking the cube over. */
const SCRAMBLE_SECONDS = 40;
/** Goes a new case takes, with the known ones in between. */
const NEW_GOES = 8;
const WEAK_SECONDS = { least: 90, most: 240 };
const WEAK_CASES = 3;
/** After this many days away, start with something that goes well. */
const AWAY_DAYS = 7;
/** Only a longer gap than this is worth mentioning. */
const WORTH_SAYING_DAYS = 7;

const SOLID: readonly SkillState[] = ['known', 'slow'];

export const LOOK_AHEAD: ItemId = 'look:pairs';

export function planSession(input: SessionInput): SessionPart[] {
  const { minutes, catalogue, attempts, reports, goalMs } = input;
  const today = dayOf(input.now);
  const skills = skillsOf(catalogue, attempts, goalMs);
  const perGo = (item: ItemId) => input.secondsPerGo?.(kindOf(item)) ?? SECONDS[kindOf(item)];
  const perSolve = reports.length ? median(reports.map(({ time }) => time)) / 1000 + SCRAMBLE_SECONDS : SOLVE_SECONDS;
  const parts: SessionPart[] = [];
  // A session always ends with at least one real solve.
  let left = minutes * 60 - perSolve;
  const plan = (part: Omit<SessionPart, 'seconds'>, seconds: number) => {
    parts.push({ ...part, seconds: Math.round(seconds) });
    left -= seconds;
  };

  const due = dueItems(input, skills, today);
  const budget = minutes < WEAK_FROM ? left : left / 2;
  const reviews = due.items.filter((item, i) => i < MOST_REVIEWS && due.items.slice(0, i + 1).reduce((sum, id) => sum + perGo(id), 0) <= budget);
  if (reviews.length) {
    const slow = slowOnes(reviews, skills);
    plan({ part: 'review', items: reviews, goes: reviews.length + slow.length, why: due.why }, [...reviews, ...slow].reduce((sum, id) => sum + perGo(id), 0));
  }

  const fresh = minutes > NEW_FROM ? newItem(catalogue, skills, input.knows) : null;
  const newSeconds = fresh ? NEW_GOES * perGo(fresh.item) : 0;

  const weak = minutes >= WEAK_FROM ? weakSpot(input, skills, today) : null;
  if (weak) {
    const seconds = Math.min(WEAK_SECONDS.most, Math.max(WEAK_SECONDS.least, left - newSeconds));
    const each = median(weak.items.map(perGo));
    const goes = Math.max(weak.items.length, Math.floor(seconds / each));
    plan({ part: 'weak', items: weak.items, goes, why: weak.why, spot: weak.spot }, goes * each);
  }
  if (fresh) plan({ part: 'new', items: [fresh.item], goes: NEW_GOES, why: fresh.why }, newSeconds);

  const missing = ENOUGH_SOLVES - reports.length;
  const solves = 1 + Math.max(0, Math.floor(left / perSolve));
  parts.push({
    part: 'solves', items: [], goes: solves, seconds: Math.round(solves * perSolve),
    why: missing > 0 ? 'Five solves show where your time goes.' : '',
  });
  return parts;
}

/** Cases that are remembered but take too long get a second go, not an earlier review. */
export const slowOnes = (items: readonly ItemId[], skills: ReadonlyMap<ItemId, Skill>): ItemId[] =>
  items.filter((item) => skills.get(item)?.state === 'slow');

/** What's about to be forgotten, most likely and most common first. */
function dueItems({ catalogue, knows, attempts }: SessionInput, skills: Map<ItemId, Skill>, today: number): { items: ItemId[]; why: string } {
  const claimed = ({ id }: CatalogueItem) => !!knows?.has(id) && skills.get(id)!.goes === 0;
  const loss = ({ id, share }: CatalogueItem) => {
    const { memory, lastDay } = skills.get(id)!;
    return share * (memory && lastDay !== null ? 1 - recall(memory, today - lastDay) : 1);
  };
  const due = catalogue.filter((info) => claimed(info) || (skills.get(info.id)!.due ?? Infinity) <= today)
    .toSorted((a, b) => loss(b) - loss(a));
  if (!due.length) return { items: [], why: '' };

  const lastPractice = attempts.map(({ at }) => dayOf(at)).reduce((last, day) => (day <= today ? Math.max(last, day) : last), 0);
  if (attempts.length && today - lastPractice >= AWAY_DAYS) {
    const strength = ({ id }: CatalogueItem) => skills.get(id)!.memory?.stability ?? 0;
    const [best] = catalogue.filter(({ id }) => SOLID.includes(skills.get(id)!.state)).toSorted((a, b) => strength(b) - strength(a));
    return { items: [...new Set([...(best ? [best.id] : []), ...due.map(({ id }) => id)])], why: '' };
  }

  const [first] = due;
  const { state, lastDay, goes } = skills.get(first.id)!;
  const gap = today - (lastDay ?? today);
  const why = goes === 0 ? 'A quick check of the ones you know.'
    : state === 'forgotten' ? `${first.name} slipped last time.`
      : state === 'learning' ? `Did ${first.name} stick?`
        : gap < WORTH_SAYING_DAYS ? '' : `${due.length === 1 ? 'Last' : `${first.name} was last`} seen ${gap} days ago.`;
  return { items: due.map(({ id }) => id), why };
}

/** One new thing at a time: finish the one that's started, or begin the next if everything so far is solid. */
export function newItem(catalogue: readonly CatalogueItem[], skills: ReadonlyMap<ItemId, Skill>, knows?: ReadonlySet<ItemId>): { item: ItemId; why: string } | null {
  const learnable = catalogue.filter(({ id }) => isLastLayer(id) || kindOf(id) === 'f2l');
  const skill = ({ id }: CatalogueItem) => skills.get(id)!;
  const unfinished = learnable.find((info) => skill(info).goes > 0 && !skill(info).settling && ['new', 'learning'].includes(skill(info).state));
  if (unfinished) return { item: unfinished.id, why: `${unfinished.name} isn’t solid yet.` };
  if (learnable.some((info) => skill(info).state === 'learning' || skill(info).state === 'forgotten')) return null;

  // What the solver says they know may turn out to need learning first.
  if (learnable.some(({ id }) => knows?.has(id) && skills.get(id)!.goes === 0)) return null;
  const next = learnable.find((info) => skill(info).goes === 0);
  if (!next) return null;
  const [last] = learnable.filter((info) => skill(info).learnedOn !== null && kindOf(info.id) === kindOf(next.id))
    .toSorted((a, b) => skill(b).learnedOn! - skill(a).learnedOn!);
  return {
    item: next.id,
    why: last ? `${last.name} is solid, so here’s ${next.name}.` : `${next.name} comes up once in ${Math.round(1 / next.share)} solves.`,
  };
}

/** The step that costs the most, and what to do about it. */
function weakSpot({ catalogue, attempts, reports, goalMs, spots = [] }: SessionInput, skills: Map<ItemId, Skill>, today: number): (WeakSpot & { items: ItemId[] }) | null {
  const cost = (info: CatalogueItem) => {
    const { seeMs, turnMs } = skills.get(info.id)!;
    return ((seeMs ?? 0) + (turnMs ?? 0)) / itemTarget(info, goalMs);
  };
  const slowest = (kind: Kind) => catalogue.filter(({ id }) => kindOf(id) === kind && SOLID.includes(skills.get(id)!.state))
    .toSorted((a, b) => cost(b) - cost(a)).slice(0, WEAK_CASES).map(({ id }) => id);
  const items: Record<Spot, () => ItemId[]> = {
    cross: () => [blindItem(blindLevel(attempts))],
    finding: () => [LOOK_AHEAD],
    pairs: () => slowest('f2l'),
    oll: () => slowest('oll'),
    pll: () => slowest('pll'),
  };
  const [first, second] = weakSpots(reports, goalMs).map((spot) => ({ ...spot, items: items[spot.spot]() }))
    .filter((spot) => spot.items.length && spot.over > 0);
  if (!first || !second) return first ?? null;

  // The same thing gets stale after a few days, sooner if something else costs nearly as much.
  const days = [...new Map(spots.map(({ spot, at }) => [dayOf(at), spot]))].filter(([day]) => day < today).map(([, spot]) => spot);
  const running = days.length - 1 - days.findLastIndex((spot) => spot !== first.spot);
  return running >= (first.over < 2 * second.over ? 2 : 4) ? second : first;
}
