import { NEW_GOES } from './blocks';
import { dayOf } from './days';
import { dueItems } from './due';
import type { Focus } from './focus';
import { type PathStep, fullOllWaits, heldBack, nowOn } from './path';
import { type CaseRecord, recordsOf } from './record';
import { count } from './say';
import { type Skill, believed, inOrder, isSolid, skillsOf } from './skill';
import { ENOUGH_SOLVES, type Spot, median, weakSpots } from './targets';
import { secs } from './week';
import { type Attempt, type CatalogueItem, type ItemId, type Kind, type SolveReport, isLastLayer, kindOf } from './types';
import { type Exercise, LOOK_AHEAD, LOOK_FIRST, LOOK_PAIRS, casesOf, todaysWeak } from './weak';

/** One part of a session: what to do, for how long, and one sentence on why, or none. */
export interface SessionPart {
  /** `crosses` was a few crosses to begin with. They're a weak point like any other now, and no plan has this part any more. */
  part: 'crosses' | 'review' | 'weak' | 'new' | 'solves';
  /** In the order they come, some more than once. If there's only one, all the goes are about that. */
  items: readonly ItemId[];
  goes: number;
  seconds: number;
  why: string;
  spot?: Spot;
  /** For a weak spot that's about cases: those, with what to get each to. */
  focus?: readonly Focus[];
  /** For a weak point that's a whole step: how far that's over what it may take, in milliseconds. Only on the first part about it. */
  overMs?: number;
  /** For something new that's another algorithm for a case they know: that one. */
  alg?: string;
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
  /** What this week is about, for as long as it's over its target: that leads the session. */
  week?: { spot: Spot; item?: ItemId };
  /** Usual seconds for one go, set-up included, once measured. */
  secondsPerGo?: (what: Kind | ItemId) => number | null;
  /** Cases that wait their turn: no new part begins one of these. */
  held?: ReadonlySet<ItemId>;
  /** The perms in the order to learn them, from `pathOf`. With it, the one new thing of a session is what's due there, and `held` are those that wait. */
  path?: readonly PathStep[];
  /** Once it's under way: how many minutes are gone, and which parts have been done. */
  spent?: number;
  done?: readonly SessionPart['part'][];
}

/** Everything the parts are chosen from. */
export interface Facts extends SessionInput {
  skills: ReadonlyMap<ItemId, Skill>;
  records: ReadonlyMap<ItemId, CaseRecord>;
  today: number;
  /** When the session began. */
  began: string;
  /** The new thing of the session, which no weak point is about besides. */
  fresh?: ItemId;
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
/** Beside weak points, something new is planned for this part of the practice at most. */
const NEW_PART = 1 / 4;
/** One weak point takes at least this long and at most that, however long the session is; a go at a case or two that go wrong takes `short`, enough for three in a row. All of them together take this part of the session at most: the rest is for real solves. */
const WEAK_SECONDS = { least: 90, most: 240, short: 60 };
const WEAK_PART = 2 / 3;
/** Beside weak points, going over what's due takes this long at most. */
const REVIEW_SECONDS = 60;

/**
 * What to do in the time there is. Goes take longer or shorter than expected, and how they go
 * changes what's best next. So ask again before each part, with `spent` and `done`, and run the
 * first one of the answer, until it's empty. Most of it is for the weak points, by what each costs. After those comes
 * the one new thing of the day, if there is one, and what's due to be gone over.
 * It ends with real solves: ask after each one, and it says whether there's time for another.
 */
export function planSession(input: SessionInput): SessionPart[] {
  const { minutes, now, catalogue, reports, goalMs, spent = 0, done = [] } = input;
  const attempts = inOrder(input.attempts, now);
  const skills = skillsOf(catalogue, attempts, goalMs, now, input.knows);
  // One that went right in a solve once is checked like those they say they know. One that a solve showed done some other way isn't believed.
  const knows = new Set([...believed(input.knows ?? [], skills), ...[...skills.values()].filter(({ hunch }) => hunch).map(({ item }) => item)]);
  const began = new Date(new Date(now).getTime() - spent * 60_000).toISOString();
  const facts: Facts = {
    ...input, knows, attempts, skills, records: recordsOf(catalogue, attempts, skills, knows, now), today: dayOf(now), began, perGo: (item) => secondsPerGo(item, input.secondsPerGo), held: waiting(input),
  };
  const { perGo } = facts;
  const perSolve = Math.round(secondsPerSolve(reports));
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
  const fresh = isOpen('new') ? newThing(facts) : null;
  // A case of the week that's being learned again is the new one.
  const isNewOfWeek = !!week?.item && fresh?.item === week.item;

  // The weak points are chosen as the session begins, so that they stay the same while it's under way.
  const weakDone = done.filter((part) => part === 'weak' || part === 'crosses').length;
  const asBegan = (): Facts => {
    const before = attempts.filter(({ at }) => at < began);
    const then = skillsOf(catalogue, before, goalMs, began, input.knows);
    return { ...facts, attempts: before, skills: then, records: recordsOf(catalogue, before, then, knows, began), now: began };
  };
  const start = spent ? asBegan() : facts;
  const planned = spent ? newThing(start) : fresh;
  const cap = WEAK_PART * minutes * 60;
  const chosen = done.includes('solves') ? [] : todaysWeak({ ...start, ...(planned && { fresh: planned.item }) });
  // Where the week is about a step and the way to get faster at it is another case, that case is its practice, and leads.
  const newLeads = !!fresh && (isNewOfWeek || (!!week && !week.item && week.spot === kindOf(fresh.item) && !chosen[0]?.exercise.ofWeek));
  const weak = chosen.flatMap(({ exercise, part, rank }) => {
    const seconds = part ? Math.min(WEAK_SECONDS.most, Math.max(WEAK_SECONDS.least, part * cap)) : exercise.overMs === undefined ? WEAK_SECONDS.short : WEAK_SECONDS.least;
    const { then, first, why } = exercise;
    return then && seconds >= 2 * WEAK_SECONDS.least
      ? [{ exercise, item: first, seconds: seconds / 2, why, rank }, { exercise, item: then, seconds: seconds / 2, why: '', rank: rank + 0.5 }]
      : [{ exercise, item: first, seconds, why, rank }];
  }).slice(weakDone);

  const reviewing = isOpen('review');
  const none = { items: [] as ItemId[], why: '' };
  // Going over what's due takes half of the time when there's something new to do, and beside a weak point a minute at most,
  // of what that leaves. Only a case that isn't solid yet can't wait: that one is gone over whatever else there is.
  const half = left / 2 >= WEAK_SECONDS.least && fresh ? left / 2 : left;
  const forReview = weak.length ? Math.min(REVIEW_SECONDS, Math.max(0, left - WEAK_SECONDS.least)) : half;
  const goOver = (not?: ItemId) => (reviewing ? dueItems(facts, Math.max(forReview, cost(dueItems(facts, left, not, true).items)), not) : none);
  let due = goOver(fresh?.item);
  const room = left - cost(due.items);

  // The weak points come first. Something new only comes besides them, never instead: it's planned for a quarter of the
  // practice at most, and where that's too little to learn anything, it waits for a longer session.
  const perNew = fresh ? perGo(fresh.item) : 0;
  const beside = weak.length > 0 && !newLeads;
  const forNew = beside ? room * NEW_PART : room;
  const newGoes = fresh && forNew >= LEAST_NEW * perNew ? Math.min(NEW_GOES, Math.floor(room / perNew)) : 0;
  const newSeconds = Math.min(newGoes, beside ? LEAST_NEW : NEW_GOES) * perNew;
  // An unfinished case that has to wait is at least gone over.
  if (fresh && !newGoes) due = goOver();

  // Each weak point gets its part of the time. If that's too little for all of them, the least of them waits.
  let fit = weak;
  let scale = 1;
  for (const forWeak = left - cost(due.items) - newSeconds; fit.length; fit = fit.filter((one) => one.rank < Math.max(...fit.map(({ rank }) => rank)))) {
    scale = Math.min(1, forWeak / fit.reduce((sum, { seconds }) => sum + seconds, 0));
    if (fit.every(({ seconds }) => seconds * scale >= Math.min(seconds, WEAK_SECONDS.least))) break;
  }
  const told = new Set<Exercise>();
  // What one doesn't use, because its goes don't divide its time, goes to the next.
  let over = 0;
  for (const { exercise, item, seconds, why } of fit) {
    const { spot, focus, overMs } = exercise;
    const isFirst = !told.has(exercise) && item === exercise.first;
    told.add(exercise);
    const goes = Math.max(1, Math.min(exercise.most, Math.floor((seconds * scale + over) / perGo(item))));
    over = Math.max(0, seconds * scale + over - goes * perGo(item));
    plan({
      part: 'weak', items: item === exercise.first ? exercise.items(goes) : [item], goes, spot, why, seconds: Math.round(goes * perGo(item)),
      ...(focus && { focus }), ...(isFirst && overMs !== undefined && { overMs }),
    });
  }
  if (fresh && newGoes) {
    // Knowing few cases is why the step takes so long, so that's the reason for a new one.
    const isCure = skills.get(fresh.item)!.goes === 0 && !fresh.alg && worst?.over > 0 && worst.spot === kindOf(fresh.item);
    const why = isCure ? `${worst.why.slice(0, -1)}, so here’s ${fresh.name}.` : fresh.why;
    const part: SessionPart = { part: 'new', items: [fresh.item], goes: newGoes, why, seconds: Math.round(newSeconds), ...(fresh.alg && { alg: fresh.alg }) };
    // What the week is about comes before everything.
    if (newLeads) parts.unshift(part);
    else parts.push(part);
    left -= part.seconds;
  }
  if (due.items.length) plan({ part: 'review', ...due, goes: due.items.length, seconds: Math.round(cost(due.items)) });

  const solves = 1 + Math.max(0, Math.floor(left / perSolve));
  plan({ part: 'solves', items: [], goes: solves, why: whySolves(reports.length, solves), seconds: Math.round(solves * perSolve) });
  return parts;
}

/**
 * The cases nothing begins: the perms that wait on the path, and every OLL beyond two looks until solves are fast enough for
 * those. An easier algorithm that's only offered holds nothing up: whether to change is for them to say, on the path's own page.
 */
export function waiting({ catalogue, reports, path, held = new Set() }: Pick<SessionInput, 'catalogue' | 'reports' | 'path' | 'held'>): Set<ItemId> {
  const usual = reports.length >= ENOUGH_SOLVES ? median(reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-RECENT).map(({ time }) => time)) : null;
  const waits = new Set([...(path ? heldBack(path) : held), ...fullOllWaits(catalogue, usual)]);
  const now = path && nowOn(path);
  const next = path?.find(({ is }) => is === 'later');
  if (now?.phase === 'easier' && !now.easier?.taken && next) waits.delete(next.item);
  return waits;
}

/**
 * The one new thing of a session, or none. It's what's due on a path: a perm that isn't known yet, a case of the two-look
 * OLL that isn't, or an easier algorithm they chose for a perm they know. Pairs are never new: those are found, not learned.
 * Nothing is begun on the day the last one stuck, nor while one that was learned keeps going wrong in solves.
 */
function newThing(facts: Facts): (NonNullable<ReturnType<typeof newItem>> & { alg?: string }) | null {
  const { catalogue, skills, knows, held, path, reports, goalMs, today } = facts;
  const now = path && nowOn(path);
  if (now?.phase === 'easier' && now.easier?.taken) {
    const { item, name, easier: { alg, why } } = now;
    return { item, name, alg, why: why ? `An easier ${name}: ${why[0].toLowerCase()}${why.slice(1)}.` : `Your new ${name}.` };
  }
  // A whole OLL in one look is only worth learning where OLL loses time.
  const isOllOver = overTarget(reports, goalMs).has('oll');
  const open = catalogue.filter(({ id, looks }) => !held?.has(id) && (kindOf(id) === 'pll' || (kindOf(id) === 'oll' && (looks === 2 || isOllOver))));
  const any = newItem(open, skills, knows);
  if (!any) return null;
  // It comes from the step that loses more in a solve, where there's a choice. One that was begun is finished before another
  // one starts, and of two that were begun, that step's.
  const loses = lastLayerLoss(reports, goalMs);
  const worse = loses.pll > loses.oll ? 'pll' : loses.oll > loses.pll ? 'oll' : null;
  const of = (kind: Kind | Spot | null | undefined) => (kind && kind !== kindOf(any.item) && newItem(open.filter(({ id }) => kindOf(id) === kind), skills, knows)) || null;
  const isBegun = (one: { item: ItemId } | null) => !!one && skills.get(one.item)!.goes > 0;
  if (isBegun(any)) {
    const other = of(worse);
    return other && isBegun(other) ? other : any;
  }
  // One of the week's step comes first, for as long as the week is about one.
  const next = of(facts.week?.spot) ?? (facts.week && kindOf(any.item) === facts.week.spot ? any : of(worse) ?? any);
  if (isBegun(next)) return next;
  // One that keeps going wrong is put right first: a short go at it as a weak point, and it's out of the way.
  const isShaky = casesOf(kindOf(next.item) as 'oll' | 'pll', facts).some(({ trouble, rests }) => trouble === 'wrong' && !rests);
  const stuckToday = [...skills.values()].some(({ learnedOn }) => learnedOn === today);
  return isShaky || stuckToday ? null : next;
}

const RECENT = 25;

const SPOT_WORDS: Record<Spot, string> = { cross: 'the cross', finding: 'finding pairs', pairs: 'turning pairs', oll: 'OLL', pll: 'PLL', rotations: 'turning the cube' };

/**
 * What a session is for, in one line: its weak points with what they cost together against the target, or the case that
 * goes wrong, and the new thing after them. Empty if it's only solves.
 */
export function sessionLine(parts: readonly SessionPart[], catalogue: readonly CatalogueItem[], goalMs: number): string {
  const weak = parts.filter(({ part }) => part === 'weak' || part === 'crosses');
  const fresh = parts.find(({ part }) => part === 'new');
  const called = (item: ItemId) => {
    const name = catalogue.find(({ id }) => id === item)?.name ?? '';
    return kindOf(item) === 'pll' ? `the ${name} perm` : /^\d/.test(name) ? `OLL ${name}` : name;
  };
  const then = fresh && called(fresh.items[0]) ? ` Then ${called(fresh.items[0])}.` : '';
  const steps = weak.filter(({ overMs }) => overMs !== undefined);
  if (steps.length) {
    const names = [...new Set(steps.map(({ spot }) => SPOT_WORDS[spot!]))];
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    // What turning the cube costs is inside what the pairs take: not counted twice.
    const inPairs = steps.some(({ spot }) => spot === 'finding' || spot === 'pairs');
    const over = steps.reduce((sum, { spot, overMs }) => sum + (spot === 'rotations' && inPairs ? 0 : overMs!), 0);
    return `${list[0].toUpperCase()}${list.slice(1)}: ${secs(over)} s over your ${secs(goalMs)} s pace.${then}`;
  }
  const [first] = weak;
  const [one] = first?.focus ?? [];
  const about = first?.why || (one?.trouble === 'turns' && one.figure ? `One pair takes you ${one.figure.value} turns. ${one.figure.of} are enough.` : '');
  if (about) return `${about}${then}`;
  return fresh?.why || parts.find(({ part }) => part === 'review')?.why || '';
}

/** Solves that say how many looks a step takes them now. */
const LOOKS_SOLVES = 25;

/**
 * What OLL and PLL each lose in a solve, in milliseconds: the time over what the step may take, or the time of the looks
 * it took beyond the two-look way, whichever is more. A step that's within its time can still take a look too many.
 */
export function lastLayerLoss(reports: readonly SolveReport[], goalMs: number): Record<'oll' | 'pll', number> {
  const spots = weakSpots(reports, goalMs);
  const latest = reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-LOOKS_SOLVES);
  const loss = (kind: 'oll' | 'pll') => {
    const steps = latest.flatMap(({ steps: all }) => all.filter(({ step, turns }) => step === kind && turns > 0));
    const looks = steps.map(({ seeing, turning, cases = [] }) => {
      const extra = Math.max(0, ...cases.map((one) => one.extra ?? 0));
      return (extra * (seeing + turning)) / Math.max(1, cases.filter(({ ok }) => ok).length, extra + 1);
    });
    const over = spots.find(({ spot }) => spot === kind)?.over ?? 0;
    return Math.max(0, over, looks.length ? looks.reduce((sum, ms) => sum + ms, 0) / looks.length : 0);
  };
  return { oll: loss('oll'), pll: loss('pll') };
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
