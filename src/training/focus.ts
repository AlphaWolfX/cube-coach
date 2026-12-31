import { reviews } from './blocks';
import { shuffled } from './random';
import type { CaseRecord } from './record';
import { IN_A_ROW, type Skill, group, isClean, isKnown, isWrong, rightInARow, usualMs } from './skill';
import { SEEING, itemTarget, median } from './targets';
import { type Attempt, type CatalogueItem, type ItemId, type NextTask, type SolveReport, type Task, isLastLayer, kindOf } from './types';

/**
 * Why a case takes longer than it may. new: it isn't done in one look yet. wrong: it often goes wrong.
 * turns: more turns than it takes. seeing and turning: the part that's furthest over.
 */
export type Trouble = 'new' | 'wrong' | 'turns' | 'seeing' | 'turning';

/** A case to work on, and what it's to get to. */
export interface Focus {
  item: ItemId;
  trouble: Trouble;
  /** How long it usually takes in a solve, looking included, and how long it may for the target. For a new one, that's in two looks. */
  usualMs: number;
  targetMs: number;
  /** What it costs over the target in an average solve. */
  costMs: number;
  /** What the trouble is about: milliseconds for seeing and turning, turns used and needed, or how often it went wrong. */
  figure?: { value: number; of: number };
  /** It went well enough in practice since it last came up in a solve, so its chance there comes first. */
  rests?: boolean;
}

export interface FocusFacts {
  catalogue: readonly CatalogueItem[];
  /** Every go so far, those in solves included, oldest first. */
  attempts: readonly Attempt[];
  reports: readonly SolveReport[];
  skills: ReadonlyMap<ItemId, Skill>;
  records: ReadonlyMap<ItemId, CaseRecord>;
  knows: ReadonlySet<ItemId>;
  goalMs: number;
  /** Cases that wait their turn: nothing begins one of these. */
  held?: ReadonlySet<ItemId>;
}

/** Cases in one run: few enough to get somewhere with each. */
const CASES = 3;
/** Pairs that say how someone does them now. */
const RECENT_PAIRS = 200;
/** One time at a case says little, so it's taken together with this many of how they do any pair. */
const PRIOR = 3;
/** A pair that took this many times as long as usual was something else, such as a dropped cube. */
const ODD = 3;
/** This many turns more than it takes, and that's what to work on first. */
const DETOUR = 3;
const STEP_SOLVES = 25;

const mean = (list: readonly number[]) => list.reduce((sum, value) => sum + value, 0) / list.length;
const timeOf = ({ seeMs, turnMs }: Attempt) => (seeMs ?? 0) + turnMs;
/** `isRepeat`: they knew which case was coming, so how long they looked says nothing. */
export const isWithin = (go: Attempt, targetMs: number, isRepeat = false): boolean =>
  isClean(go) && (targetMs === Infinity || (isRepeat ? go.turnMs <= (1 - SEEING) * targetMs : go.seeMs !== null && timeOf(go) <= targetMs));
/** The goes at a last-layer case that came straight after one at the same case. */
const repeatsIn = (goes: readonly Attempt[]): ReadonlySet<Attempt> => new Set(goes.filter(({ item }, i) => isLastLayer(item) && goes[i - 1]?.item === item));

/** The part that's further over what it may take. */
function slower(seeMs: number, turnMs: number, targetMs: number): Pick<Focus, 'trouble' | 'figure'> {
  return seeMs - SEEING * targetMs > turnMs - (1 - SEEING) * targetMs
    ? { trouble: 'seeing', figure: { value: seeMs, of: SEEING * targetMs } } : { trouble: 'turning', figure: { value: turnMs, of: (1 - SEEING) * targetMs } };
}

/** The cases of a step that cost time against the target, the costliest first. Only one that's new, because two would get mixed up. */
export function focusOn(kind: 'f2l' | 'oll' | 'pll', facts: FocusFacts): Focus[] {
  const goes = group(facts.attempts.filter(({ item }) => kindOf(item) === kind), ({ item }) => item);
  const once = new Set<ItemId>();
  const found = kind === 'f2l' ? pairs(facts, goes, once) : lastLayer(kind, facts);
  const repeats = repeatsIn(facts.attempts);
  return found.filter(({ costMs }) => costMs > 0)
    // What went well enough in practice has its chance in a solve first.
    .map((focus) => ({ focus, isDone: isDone(goes.get(focus.item) ?? [], focus, repeats) }))
    // A pair that came up once may just have gone badly that time: it comes after those that show a habit.
    .sort((a, b) => Number(a.isDone) - Number(b.isDone) || Number(once.has(a.focus.item)) - Number(once.has(b.focus.item)) || b.focus.costMs - a.focus.costMs)
    .map(({ focus, isDone: rests }) => (rests ? { ...focus, rests } : focus));
}

/**
 * It was as fast as it has to be since it last came up in a solve. One that goes wrong: it went right since it last went
 * wrong in a solve, and it's back the next time it does.
 */
function isDone(goes: readonly Attempt[], { targetMs, trouble }: Focus, repeats: ReadonlySet<Attempt>): boolean {
  const since = goes.slice(goes.findLastIndex((go) => (trouble === 'wrong' ? isWrong(go) : go.source === 'solve')) + 1);
  // How long it took to see in a solve says nothing about whether it went right.
  return trouble !== 'new' && inARow(since, trouble === 'wrong' ? Infinity : targetMs, repeats) >= IN_A_ROW;
}

function inARow(goes: readonly Attempt[], targetMs: number, repeats: ReadonlySet<Attempt>): number {
  let run = 0;
  let most = 0;
  for (const go of goes) most = Math.max(most, run = isWithin(go, targetMs, repeats.has(go)) ? run + 1 : 0);
  return most;
}

/** Each case came up only a few times, so what's known about all pairs fills in for what isn't known about one. `once` gets those that came up a single time. */
function pairs({ catalogue, attempts, goalMs }: FocusFacts, goes: ReadonlyMap<ItemId, readonly Attempt[]>, once: Set<ItemId>): Focus[] {
  const cases = new Map(catalogue.filter(({ id }) => kindOf(id) === 'f2l').map((info) => [info.id, info]));
  const met = attempts.filter(({ item, source }) => source === 'solve' && cases.has(item)).slice(-RECENT_PAIRS);
  if (!met.length) return [];
  const best = (item: ItemId) => cases.get(item)!.turns ?? 0;
  const usual = median(met.map(timeOf));
  const usable = met.filter((go) => timeOf(go) <= ODD * usual);
  const all = { see: mean(usable.map(({ seeMs }) => seeMs ?? 0)), turn: mean(usable.map(({ turnMs, turns }) => turnMs / Math.max(1, turns))), extra: mean(usable.map(({ item, turns }) => turns - best(item))) };
  const latest = new Set(usable);
  return [...cases.values()].flatMap((info): Focus[] => {
    const some = (goes.get(info.id) ?? []).filter((go) => latest.has(go));
    if (!some.length) return [];
    if (some.length === 1) once.add(info.id);
    const guess = (own: readonly number[], prior: number) => (own.reduce((sum, value) => sum + value, 0) + PRIOR * prior) / (own.length + PRIOR);
    const turns = guess(some.map((go) => go.turns), best(info.id) + all.extra);
    const see = guess(some.map(({ seeMs }) => seeMs ?? 0), all.see);
    const turn = guess(some.map(({ turnMs }) => turnMs), all.turn * (best(info.id) + all.extra));
    const targetMs = itemTarget(info, goalMs);
    const detour = turns - best(info.id);
    return [{
      item: info.id, usualMs: see + turn, targetMs, costMs: info.share * (see + turn - targetMs),
      ...(info.turns && detour >= DETOUR ? { trouble: 'turns', figure: { value: Math.round(turns), of: info.turns } } : slower(see, turn, targetMs)),
    }];
  });
}

function lastLayer(kind: 'oll' | 'pll', { catalogue, reports, skills, records, knows, goalMs, held }: FocusFacts): Focus[] {
  const cases = catalogue.filter(({ id }) => kindOf(id) === kind);
  const isTheirs = ({ id }: CatalogueItem) => isKnown(skills.get(id)!, knows);
  const usualLooks = looksIn(kind, reports);
  const known = cases.filter(isTheirs).flatMap((info): Focus[] => {
    const [skill, record] = [skills.get(info.id)!, records.get(info.id)];
    const [seeMs, turnMs] = record?.times ? [record.seeMs ?? 0, record.turnMs ?? 0] : [skill.seeMs ?? 0, skill.turnMs ?? 0];
    // Whoever needs two looks for the step has half the time for each, whichever case it is.
    const targetMs = itemTarget({ id: info.id, looks: Math.max(info.looks ?? 1, usualLooks) }, goalMs);
    const usual = record?.averageMs ?? usualMs(skill);
    const often = record?.lately.of ? record.lately.wrong / record.lately.of : 0;
    // Going wrong costs at least as much as doing it once more.
    const costMs = info.share * (Math.max(0, usual - targetMs) + often * usual);
    if (!usual) return [];
    return [{
      item: info.id, usualMs: usual, targetMs, costMs,
      ...(record?.standing === 'messy' ? { trouble: 'wrong', figure: { value: record.lately.wrong, of: record.lately.of } } : slower(seeMs, turnMs, targetMs)),
    }];
  });

  // The one that was begun, or else the next in the order they're best learned in.
  const others = cases.filter((info) => !isTheirs(info) && !held?.has(info.id));
  const next = others.find(({ id }) => skills.get(id)!.goes > 0) ?? others[0];
  const looks = next && usualInTwo(kind, reports);
  if (!looks) return known;
  const targetMs = itemTarget(next, goalMs);
  return [...known, { item: next.id, trouble: 'new', usualMs: looks, targetMs, costMs: next.share * Math.max(0, looks - targetMs) }];
}

/** The latest solves in which the step had something to do. */
const stepsOf = (kind: 'oll' | 'pll', reports: readonly SolveReport[]) =>
  reports.toSorted((a, b) => (a.at < b.at ? -1 : 1)).slice(-STEP_SOLVES).flatMap(({ steps: all }) => all.filter(({ step, turns }) => step === kind && turns > 0));

/** How many looks the step usually takes them: one for whoever knows every case, two for whoever does the edges or the corners first. */
function looksIn(kind: 'oll' | 'pll', reports: readonly SolveReport[]): number {
  const steps = stepsOf(kind, reports);
  return steps.length ? mean(steps.map(({ cases = [] }) => Math.max(1, cases.filter(({ ok }) => ok).length))) : 1;
}

/** How long the step takes when it isn't done in one look, or at all if that never happened. */
function usualInTwo(kind: 'oll' | 'pll', reports: readonly SolveReport[]): number | null {
  const steps = stepsOf(kind, reports);
  const inTwo = steps.filter(({ cases = [] }) => cases.length > 1 || cases.some(({ ok }) => !ok));
  const some = inTwo.length ? inTwo : steps;
  return some.length ? median(some.map(({ seeing, turning }) => seeing + turning)) : null;
}

/** What one run is about. */
export const forOneRun = (focuses: readonly Focus[]): Focus[] => focuses.slice(0, CASES);

/** Goes at one case before it's time for another, however it goes. */
const MOST = { new: 10, other: 8 };
/** How often every turn is shown first. Whoever is only slow at an algorithm knows it already, but a pair that takes long to see has an easier way. */
const SHOWN: Record<Exclude<Trouble, 'new'>, number> = { wrong: 1, turns: 1, seeing: 0, turning: 0 };

/** Cases that look the same at first. */
const ALIKE: readonly (readonly ItemId[])[] = [
  ...['T Ra Rb', 'Ja Jb F', 'Ua Ub', 'H Z', 'Aa Ab V', 'Ga Gb Gc Gd', 'Na Nb', 'V Y E'].map((names) => names.split(' ').map((name): ItemId => `pll:${name}`)),
  ['oll:27', 'oll:26'],
];

/**
 * One case after another, each until it's gone right within its target three times in a row, and then all of them once
 * more in no order. A new one only has to go right. What goes wrong is done again at once with help at hand. Once a
 * last-layer case went right, every second go is another one of those they know, or there'd be nothing to recognise.
 */
export function focusRun(focuses: readonly Focus[], random = Math.random, known: readonly ItemId[] = []): NextTask {
  let at = 0;
  let from = 0;
  let last: NextTask | null = null;
  /** One that looks like it, if they know one. Not one that's still to come, because that one is introduced first. */
  const another = (item: ItemId, before?: ItemId): ItemId | undefined => {
    const later = focuses.slice(at + 1).map((focus) => focus.item);
    const others = known.filter((one) => one !== item && kindOf(one) === kindOf(item) && !later.includes(one));
    const alike = others.filter((one) => ALIKE.some((some) => some.includes(one) && some.includes(item)));
    const pool = alike.length ? alike : others;
    const fresh = pool.length > 1 ? pool.filter((one) => one !== before) : pool;
    return fresh[Math.floor(random() * fresh.length)];
  };
  return (done, skipped) => {
    for (; at < focuses.length; at++, from = done.length) {
      const focus = focuses[at];
      const goes = done.slice(from);
      const task = skipped?.item === focus.item ? null : goAt(focus, goes);
      const go = goes.at(-1);
      if (task && isLastLayer(focus.item) && go?.item === focus.item && !skipped) {
        const { mistake } = go;
        // They're next to each other now, so what tells them apart can be seen.
        if (mistake?.kind === 'other') return { item: mistake.item!, mode: known.includes(mistake.item!) ? 'test' : 'learn' };
        const other = go.mode !== 'learn' && isClean(go) ? another(focus.item, goes.findLast(({ item }) => item !== focus.item)?.item) : undefined;
        if (other) return { item: other, mode: 'test' };
      }
      skipped = undefined;
      if (task) return task;
    }
    if (focuses.length < 2) return null;
    last ??= reviews(shuffled(focuses.map(({ item }) => item), random));
    return last(done, skipped);
  };
}

/** `goes` are all since this case began, those at others in between included. */
function goAt({ item, trouble, targetMs }: Focus, goes: readonly Attempt[]): Task | null {
  const own = goes.filter((go) => go.item === item);
  // Nobody learns an algorithm by having to remember it first.
  if (trouble === 'new') return rightInARow(own) >= IN_A_ROW || own.length >= MOST.new ? null : { item, mode: 'learn' };
  const alone = own.filter(({ mode }) => mode !== 'learn');
  if (inARow(alone, targetMs, repeatsIn(goes)) >= IN_A_ROW || own.length >= MOST.other) return null;
  const shown = trouble === 'seeing' && !isLastLayer(item) ? 1 : SHOWN[trouble];
  if (own.length - alone.length < shown) return { item, mode: 'learn' };
  const last = alone.at(-1);
  if (!last) return { item, mode: 'test' };
  // Whoever took it for another case knows the turns.
  const isLost = isLastLayer(item) && !isClean(last) && last.mistake?.kind !== 'other';
  return isLost && own.at(-1) === last ? { item, mode: 'learn', again: true } : { item, mode: 'test' };
}

/** How many of the last goes at it in a row were good enough. */
export function streak(goes: readonly Attempt[], { item, trouble, targetMs }: Focus): number {
  const own = goes.filter((go) => go.item === item);
  if (trouble === 'new') return Math.min(IN_A_ROW, rightInARow(own));
  const alone = own.filter(({ mode }) => mode !== 'learn');
  const repeats = repeatsIn(goes);
  return Math.min(IN_A_ROW, alone.length - 1 - alone.findLastIndex((go) => !isWithin(go, targetMs, repeats.has(go))));
}
