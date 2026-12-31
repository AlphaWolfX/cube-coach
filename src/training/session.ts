import { NEW_GOES } from './blocks';
import { crossItem, crossLevel } from './crosses';
import { dayOf } from './days';
import { dueItems } from './due';
import type { Focus } from './focus';
import { count } from './say';
import { type Skill, inOrder, isSolid, skillsOf } from './skill';
import { ENOUGH_SOLVES, type Spot, median, weakSpots } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type Kind, type SolveReport, isLastLayer, kindOf } from './types';
import { LOOK_AHEAD, LOOK_FIRST, LOOK_PAIRS, weakSpot } from './weak';

/** One part of a session: what to do, for how long, and one sentence on why, or none. */
export interface SessionPart {
  part: 'crosses' | 'review' | 'weak' | 'new' | 'solves';
  /** In the order they come, some more than once. If there's only one, all the goes are about that. */
  items: readonly ItemId[];
  goes: number;
  seconds: number;
  why: string;
  spot?: Spot;
  /** For a weak spot that's about cases: those, with what to get each to. */
  focus?: readonly Focus[];
}

export interface SessionInput {
  /** How long the whole session may take. */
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
  /** What this week is about, for as long as it's over its target: that leads the session, and nothing takes turns with it. */
  week?: { spot: Spot; item?: ItemId };
  /** Usual seconds for one go, set-up included, once measured. */
  secondsPerGo?: (what: Kind | ItemId) => number | null;
  /** Cases that wait their turn: no new part begins one of these. */
  held?: ReadonlySet<ItemId>;
  /** Once it's under way: how many minutes are gone, and which parts have been done. */
  spent?: number;
  done?: readonly SessionPart['part'][];
}

/** Everything the parts are chosen from. */
export interface Facts extends SessionInput {
  skills: ReadonlyMap<ItemId, Skill>;
  today: number;
  perGo: (item: ItemId) => number;
}

export const SESSION_MINUTES = 10;
/** Guesses until a few goes have been timed. */
const SECONDS: Record<Exclude<Kind, 'look'>, number> = { cross: 30, f2l: 20, oll: 20, pll: 20 };
const LOOK_SECONDS: Record<ItemId, number> = { [LOOK_FIRST]: 25, [LOOK_PAIRS]: 45, [LOOK_AHEAD]: 55 };
const SOLVE_SECONDS = 90;
/** Following a scramble and looking the cube over. */
const SCRAMBLE_SECONDS = 40;
/** A longer wait than this between two solves was a break. */
const BREAK_SECONDS = 180;
const ENOUGH_GAPS = 5;
/** Enough to see a new case twice, do it with help and try it alone, or to get a started one to three in a row. */
const LEAST_NEW = 4;
const WEAK_SECONDS = { least: 90, most: 240 };
/** Whoever stops for longer than this inside their crosses starts turning before they know the way. A few to begin with help against that. */
const CROSS_STOPS_MS = 1_000;
const FIRST_CROSSES = 4;
const RECENT = 25;

/**
 * What to do in the time there is. Goes take longer or shorter than expected, and how they go
 * changes what's best next. So ask again before each part, with `spent` and `done`, and run the
 * first one of the answer, until it's empty. It begins with a few crosses for whoever stops in them, and then what costs the most.
 * It ends with real solves: ask after each one, and it says whether there's time for another.
 */
export function planSession(input: SessionInput): SessionPart[] {
  const { minutes, now, catalogue, reports, goalMs, spent = 0, done = [] } = input;
  const attempts = inOrder(input.attempts, now);
  const skills = skillsOf(catalogue, attempts, goalMs, now, input.knows);
  // One that went right in a solve once is checked like those they say they know.
  const knows = new Set([...input.knows ?? [], ...[...skills.values()].filter(({ hunch }) => hunch).map(({ item }) => item)]);
  const facts: Facts = { ...input, knows, attempts, skills, today: dayOf(now), perGo: (item) => secondsPerGo(item, input.secondsPerGo) };
  const { perGo } = facts;
  const perSolve = secondsPerSolve(reports);
  const time = (minutes - spent) * 60;
  if (time < perSolve / 2) return [];

  const parts: SessionPart[] = [];
  // A session always ends with at least one real solve.
  let left = time - perSolve;
  const plan = (part: SessionPart) => {
    parts.push(part);
    left -= part.seconds;
  };
  const cost = (items: readonly ItemId[]) => items.reduce((sum, item) => sum + perGo(item), 0);

  const isOpen = (part: SessionPart['part']) => !done.includes(part) && !done.includes('solves');
  const spotsNow = weakSpots(reports, goalMs);
  const { week } = input;
  // The week's own spot counts as the worst for as long as it's over, whatever else is by now.
  const worst = (week && !week.item && spotsNow.find(({ spot, over }) => spot === week.spot && over > 0)) || spotsNow[0];
  const wanted = overTarget(reports, goalMs);
  const isFinding = worst?.spot === 'finding' && worst.over > 0;
  if (isFinding) {
    // One pair alone has nothing to look for after it.
    wanted.delete('f2l');
    facts.catalogue = catalogue.filter(({ id }) => kindOf(id) !== 'f2l');
  }
  // A perm that waits its turn on the way to full PLL is never the new one.
  const wantedCases = catalogue.filter(({ id }) => wanted.has(kindOf(id)) && !input.held?.has(id));
  const next = isOpen('new') ? newItem(wantedCases, skills, knows) : null;
  // A new case of the week's step, unless another one is begun already.
  const ofWeek = next && week && wanted.has(week.spot as Kind) && kindOf(next.item) !== week.spot && !skills.get(next.item)!.goes
    ? newItem(wantedCases.filter(({ id }) => kindOf(id) === week.spot), skills, knows) : null;
  const fresh = ofWeek ?? next;
  // A case of the week that's being learned again is the new one: no need to drill it besides.
  if (week?.item && fresh?.item === week.item) delete facts.week;
  const weakDone = done.filter((part) => part === 'weak').length;
  const weak = done.includes('solves') || weakDone > 1 ? null : weakSpot(facts, weakDone > 0);
  const reviewing = isOpen('review');
  const stops = isOpen('crosses') && weak?.spot !== 'cross' ? crossStops(reports) : 0;
  const crossesIn = stops > CROSS_STOPS_MS ? crossItem(crossLevel(attempts).turns) : null;
  if (crossesIn && left >= FIRST_CROSSES * perGo(crossesIn)) {
    plan({ part: 'crosses', items: [crossesIn], goes: FIRST_CROSSES, seconds: Math.round(FIRST_CROSSES * perGo(crossesIn)), why: `You stop for ${(stops / 1_000).toFixed(1)} s in each cross.` });
  }
  // Half for reviews, unless the other half is too short for anything else.
  const half = left / 2 >= WEAK_SECONDS.least && (fresh || weak) ? left / 2 : left;
  let due = reviewing ? dueItems(facts, half, fresh?.item) : { items: [], why: '' };

  const roomFor = (seconds: number) => left - cost(due.items) >= seconds;
  const newSeconds = fresh ? NEW_GOES * perGo(fresh.item) : 0;
  const both = roomFor(newSeconds + WEAK_SECONDS.least);
  const canNew = !!fresh && roomFor(LEAST_NEW * perGo(fresh.item));
  const canWeak = !!weak && roomFor(WEAK_SECONDS.least);
  // Without room for both, they take turns. A case that hasn't been started yet has waited long enough.
  const lastWeak = input.spots?.length ? dayOf(input.spots.at(-1)!.at) : -Infinity;
  const newNow = canNew && (both || !canWeak || lastWeak >= (skills.get(fresh.item)!.lastDay ?? -Infinity));
  // An unfinished case that has to wait for its turn is at least gone over.
  if (fresh && !newNow && reviewing) due = dueItems(facts, canWeak ? Math.min(half, left - WEAK_SECONDS.least) : half);

  if (due.items.length) plan({ part: 'review', ...due, goes: due.items.length, seconds: Math.round(cost(due.items)) });
  if (fresh && newNow) {
    const goes = Math.min(NEW_GOES, Math.floor(left / perGo(fresh.item)));
    // Knowing few cases is why the step takes so long, so that's the reason for a new one.
    const isCure = skills.get(fresh.item)!.goes === 0 && worst?.over > 0 && worst.spot === kindOf(fresh.item);
    const why = isCure ? `${worst.why.slice(0, -1)}, so here’s ${fresh.name}.` : fresh.why;
    plan({ part: 'new', items: [fresh.item], goes, why, seconds: Math.round(goes * perGo(fresh.item)) });
  }
  if (weak && (both || !newNow) && left >= WEAK_SECONDS.least) {
    const { spot, focus, then } = weak;
    const room = Math.min(WEAK_SECONDS.most / (weakDone ? 2 : 1), left);
    const isTwo = !!then && room >= 2 * WEAK_SECONDS.least;
    const goesIn = (item: ItemId) => Math.min(weak.most, Math.floor(room / (isTwo ? 2 : 1) / perGo(item)));
    const add = (items: readonly ItemId[], goes: number, why: string) =>
      plan({ part: 'weak', items, goes, spot, why, seconds: Math.round(goes * perGo(items[0])), ...(focus && { focus }) });
    add(weak.items(goesIn(weak.first)), goesIn(weak.first), weak.why);
    if (isTwo) add([then], goesIn(then), '');
  }
  // First what costs the most: a new case, if knowing so few is why the last layer takes so long.
  const first = fresh && kindOf(fresh.item) === worst?.spot && weak?.spot !== worst.spot ? 'new' : 'weak';
  // What the week is about comes before everything, the few crosses to begin with included.
  const isOfWeek = (item: ItemId) => (week?.item ? item === week.item : kindOf(item) === week?.spot);
  const leads = !week ? null : facts.week && weak?.spot === week.spot && first === 'weak' ? 'weak' : fresh && isOfWeek(fresh.item) ? 'new' : null;
  const place = ({ part }: SessionPart) => (part === leads ? -1 : part === 'crosses' ? 0 : part === first ? 1 : 2);
  parts.sort((a, b) => place(a) - place(b));

  const solves = 1 + Math.max(0, Math.floor(left / perSolve));
  plan({ part: 'solves', items: [], goes: solves, why: whySolves(reports.length, solves), seconds: Math.round(solves * perSolve) });
  return parts;
}

/** How long they usually stop inside a cross, or 0 as long as there are too few solves to say. */
function crossStops(reports: readonly SolveReport[]): number {
  const recent = reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-RECENT);
  return recent.length < ENOUGH_SOLVES ? 0 : median(recent.map(({ steps }) => steps.find(({ step }) => step === 'cross')?.seeing ?? 0));
}

/** The kinds of cases where time is lost against the target. All of them, if nobody knows yet or it's none. */
function overTarget(reports: readonly SolveReport[], goalMs: number): Set<Kind> {
  const over = weakSpots(reports, goalMs).filter((spot) => spot.over > 0).map(({ spot }): Kind => (spot === 'finding' || spot === 'pairs' ? 'f2l' : spot));
  const kinds = over.filter((kind) => kind !== 'cross');
  return new Set(kinds.length ? kinds : ['f2l', 'oll', 'pll']);
}

function secondsPerGo(item: ItemId, measured: SessionInput['secondsPerGo']): number {
  const kind = kindOf(item);
  if (kind === 'look') return measured?.(item) ?? LOOK_SECONDS[item] ?? LOOK_SECONDS[LOOK_PAIRS];
  // An OLL takes about as long as a PLL, set-up included.
  const other = kind === 'oll' ? 'pll' : kind === 'pll' ? 'oll' : null;
  return measured?.(kind) ?? (other && measured?.(other)) ?? SECONDS[kind];
}

/** From one solve to the next, scrambling included. */
function secondsPerSolve(reports: readonly SolveReport[]): number {
  if (!reports.length) return SOLVE_SECONDS;
  const starts = reports.map(({ at }) => Date.parse(at)).sort((a, b) => a - b);
  const gaps = starts.slice(1).map((at, i) => (at - starts[i]) / 1000);
  const usual = median(reports.map(({ time }) => time)) / 1000;
  const inARow = gaps.filter((gap) => gap > usual && gap < usual + BREAK_SECONDS).slice(-2 * ENOUGH_GAPS);
  return inARow.length >= ENOUGH_GAPS ? median(inARow) : usual + SCRAMBLE_SECONDS;
}

/** Only when it comes true today. */
function whySolves(sofar: number, today: number): string {
  const missing = ENOUGH_SOLVES - sofar;
  if (missing <= 0 || missing > today) return '';
  return `${count(missing, sofar ? 'more solve' : 'solve')} show${missing === 1 ? 's' : ''} where your time goes.`;
}

/** One new thing at a time: finish the one that's started, or begin the next if the last one is solid. */
export function newItem(
  catalogue: readonly CatalogueItem[], skills: ReadonlyMap<ItemId, Skill>, knows?: ReadonlySet<ItemId>,
): { item: ItemId; name: string; why: string } | null {
  const learnable = catalogue.filter(({ id }) => isLastLayer(id) || kindOf(id) === 'f2l');
  const skill = ({ id }: CatalogueItem) => skills.get(id)!;
  const isUnsure = (item?: ItemId) => !!item && ['learning', 'forgotten'].includes(skills.get(item)?.state ?? '');

  const unfinished = learnable.find((info) => skill(info).goes > 0 && skill(info).check === null && ['new', 'learning'].includes(skill(info).state));
  if (unfinished) return { item: unfinished.id, name: unfinished.name, why: `${called(unfinished)} isn’t solid yet.` };
  if (learnable.some((info) => skill(info).state === 'learning')) return null;

  // The mirror image of one that's shaky waits, because together they get mixed up.
  const next = learnable.find((info) => skill(info).goes === 0 && !isUnsure(info.twin));
  if (!next) return null;
  // What the solver says they know may turn out to need learning first.
  if (learnable.some(({ id }) => kindOf(id) === kindOf(next.id) && knows?.has(id) && skills.get(id)!.goes === 0)) return null;
  const [last] = learnable.filter((info) => skill(info).learnedOn !== null && isSolid(skill(info)) && kindOf(info.id) === kindOf(next.id))
    .toSorted((a, b) => skill(b).learnedOn! - skill(a).learnedOn!);
  return {
    item: next.id, name: next.name,
    why: !last ? `${called(next)} comes up ${howOften(next.share)}.` : next.name ? `${last.name} is solid, so here’s ${next.name}.` : 'The last pair is solid, so here’s a new one.',
  };
}

const called = ({ name }: CatalogueItem) => name || 'This pair';

/** How often something with this chance in one solve comes up, in the middle of a sentence. */
export function howOften(share: number): string {
  const every = Math.round(1 / share);
  return every < 2 ? 'in most solves' : every === 2 ? 'in every other solve' : `once in ${every} solves`;
}
