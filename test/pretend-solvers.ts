/**
 * Pretend solvers, for measuring what practice picks. They live here, in the tests, and nowhere else: the app works
 * from nothing but the solves and goes in its own store.
 *
 * Each one has a hidden truth: how long they really look and turn, which cases they know, what goes wrong. Solves and
 * practice goes are drawn from that with noise, and fed through what the app uses to choose: `planSession`, `tasksFor`,
 * `chooseWeek` and the PLL path, glued together the way `Training` does it. Practising something makes its truth a
 * little better, at rates made up for these tests. Nothing here says how fast a person gets better: the measures
 * are about what is picked, when, and for how long.
 */
import { catalogue } from '../src/app/coaches';
import {
  type Attempt, BACK_SLOTS, type CatalogueItem, type Focus, type ItemId, type Notes, PracticeLog, type SessionPart, type SolveReport, type StepReport, type Task, type WeekChoice,
  chooseWeek, dayOf, focusOn, fromSolves, heldBack, isKnown, kindOf, pathOf, planSession, recordsOf, sessionLine, skillsOf, tasksFor, waiting, weekFocus, weekOf,
} from '../src/training';
import { SEEING, SHARES } from '../src/training/targets';

export const CATALOGUE: readonly CatalogueItem[] = catalogue();
const info = (item: ItemId) => CATALOGUE.find(({ id }) => id === item)!;
const PAIR_CASES = CATALOGUE.filter(({ id }) => kindOf(id) === 'f2l');
/** Turns a pair takes done the short way, on average. */
const PAIR_TURNS = PAIR_CASES.reduce((all, { turns = 7 }) => all + turns, 0) / PAIR_CASES.length;
const FULL_OLL = CATALOGUE.filter(({ id, looks }) => kindOf(id) === 'oll' && !looks).map(({ id }) => id);
/** What whoever does the last layer in two looks knows, and says so. */
export const TWO_LOOK_OLL = CATALOGUE.filter(({ id, looks }) => kindOf(id) === 'oll' && looks === 2).map(({ id }) => id);
export const TWO_LOOK_PLL: readonly ItemId[] = ['pll:T', 'pll:Ua', 'pll:Ub', 'pll:Y', 'pll:Z', 'pll:H'];

/** Turns of the usual algorithm. */
const TURNS: Record<string, number> = {
  'oll:45': 6, 'oll:44': 6, 'oll:2': 12, 'oll:27': 7, 'oll:26': 7, 'oll:23': 9, 'oll:24': 8, 'oll:25': 8, 'oll:22': 9, 'oll:21': 11,
  'pll:T': 14, 'pll:Ua': 11, 'pll:Ub': 11, 'pll:Y': 17, 'pll:Z': 9, 'pll:H': 7, 'pll:Jb': 13, 'pll:Ja': 10, 'pll:Aa': 9, 'pll:Ab': 9, 'pll:Rb': 13, 'pll:Ra': 14,
  'pll:V': 14, 'pll:Ga': 12, 'pll:Gb': 12, 'pll:Gc': 12, 'pll:Gd': 12, 'pll:F': 18, 'pll:E': 14, 'pll:Na': 21, 'pll:Nb': 17,
};
const turnsOf = (item: ItemId) => TURNS[item] ?? 10;
/** How often each perm comes up, out of 72. One in 72 is a skip. */
const PLL_OF_72: Record<string, number> = { Aa: 4, Ab: 4, E: 2, F: 4, Ga: 4, Gb: 4, Gc: 4, Gd: 4, H: 1, Ja: 4, Jb: 4, Na: 1, Nb: 1, Ra: 4, Rb: 4, T: 4, Ua: 4, Ub: 4, V: 4, Y: 4, Z: 2 };
const DIAGONAL = new Set(['Y', 'V', 'Na', 'Nb', 'E']);
const EDGES_AFTER: readonly (readonly [ItemId | null, number])[] = [['pll:Ua', 0.4], ['pll:Ub', 0.35], ['pll:Z', 0.1], ['pll:H', 0.05], [null, 0.1]];
const EDGE_LOOKS: readonly (readonly [ItemId | null, number])[] = [['oll:44', 0.5], ['oll:45', 0.25], ['oll:2', 0.125], [null, 0.125]];
const CORNER_LOOKS: readonly (readonly [ItemId | null, number])[] = [
  ['oll:27', 0.1667], ['oll:26', 0.1481], ['oll:23', 0.1574], ['oll:24', 0.1481], ['oll:25', 0.1481], ['oll:22', 0.125], ['oll:21', 0.0463], [null, 0.0603],
];

export type Random = () => number;
export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const gauss = (random: Random) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
/** About `value`, more or less: most within `spread` of it either way, and `value` on average. */
const about = (value: number, spread: number, random: Random) => value * Math.exp(spread * gauss(random) - (spread * spread) / 2);
const drawn = <T>(odds: readonly (readonly [T, number])[], random: Random): T => {
  let left = random() * odds.reduce((sum, [, chance]) => sum + chance, 0);
  return (odds.find(([, chance]) => (left -= chance) < 0) ?? odds[odds.length - 1])[0];
};

/** How someone does one last-layer case they know: looking, each turn, and how often it goes wrong. */
export interface Knows { seeMs: number; turnMs: number; wrong: number }

/** What a pretend solver is really like. The app never sees this, only the solves and goes that come of it. */
export interface Truth {
  /** Stops inside the cross, the turns it takes them, and how long each turn takes. */
  cross: { stopMs: number; turns: number; turnMs: number };
  /** Looking for each pair, turns more than a pair needs, and how long each turn takes. */
  pairs: { seeMs: number; extra: number; turnMs: number };
  /** Pairs they do badly: turns more than the rest, and longer to see. */
  slow: Map<ItemId, { extra: number; seeMs: number }>;
  /** Last-layer cases they do in one look. */
  knows: Map<ItemId, Knows>;
  /** Cases they're learning, and how well each sits. */
  learning: Map<ItemId, number>;
  /** How often a case being learned came out in one look in a solve. */
  shown: Map<ItemId, number>;
  /** How often they turn the whole cube during the pairs of a solve. Left out: no gyro saw their solves. */
  rotations?: number;
}

/** What turning the whole cube takes, there and finding the pieces again. */
const ROTATION_MS = 700;

const knowing = (items: readonly ItemId[], seeMs: number, turnMs: number): [ItemId, Knows][] => items.map((item) => [item, { seeMs, turnMs, wrong: 0.02 }]);

/**
 * Someone whose every step is within what `goalMs` allows, by a little. A two-look last layer: both looks of OLL, and
 * six perms. `at` is how far each part is from what the goal allows: 0.95 is 5% under.
 */
export function truthFor(goalMs: number, at: Partial<Record<'cross' | 'finding' | 'pairs' | 'oll' | 'pll', number>> = {}): Truth {
  const part = (name: keyof typeof at) => at[name] ?? 0.95;
  const cross = SHARES.cross * goalMs * part('cross');
  const f2l = SHARES.f2l * goalMs;
  // One look at OLL is half the step. A perm in one look is a bit over half of what PLL takes on average, with three in four done in two.
  const look = (ms: number, turns: number) => ({ seeMs: SEEING * ms, turnMs: ((1 - SEEING) * ms) / turns });
  const oll = look((SHARES.oll * goalMs * part('oll')) / 1.8, 8);
  const pll = look((SHARES.pll * goalMs * part('pll')) / 1.72, 12.5);
  return {
    cross: { stopMs: 0.08 * cross, turns: 8, turnMs: (0.92 * cross) / 8 },
    pairs: { seeMs: (SEEING * f2l * part('finding')) / 4, extra: 1, turnMs: ((1 - SEEING) * f2l * part('pairs')) / 4 / (PAIR_TURNS + 1) },
    slow: new Map(),
    knows: new Map([...knowing(TWO_LOOK_OLL, oll.seeMs, oll.turnMs), ...knowing(TWO_LOOK_PLL, pll.seeMs, pll.turnMs)]),
    learning: new Map(),
    shown: new Map(),
  };
}

/** What the truth comes to in an average solve, part by part, in milliseconds. */
export function usualOf(truth: Truth): Record<'cross' | 'finding' | 'pairs' | 'oll' | 'pll', number> {
  const { cross, pairs, knows } = truth;
  const one = (item: ItemId) => { const it = knows.get(item); return it ? it.seeMs + it.turnMs * turnsOf(item) : 0; };
  const mean = (odds: readonly (readonly [ItemId | null, number])[]) => odds.reduce((sum, [item, chance]) => sum + (item ? chance * one(item) : 0), 0);
  const edges = mean(EDGES_AFTER);
  const pll = Object.entries(PLL_OF_72).reduce((sum, [name, of]) => {
    const item: ItemId = `pll:${name}`;
    return sum + (of / 72) * (knows.has(item) ? one(item) : one(DIAGONAL.has(name) ? 'pll:Y' : 'pll:T') + edges);
  }, 0);
  const turns = PAIR_TURNS + pairs.extra;
  return { cross: cross.stopMs + cross.turns * cross.turnMs, finding: 4 * pairs.seeMs, pairs: 4 * turns * pairs.turnMs, oll: mean(EDGE_LOOKS) + mean(CORNER_LOOKS), pll };
}

/** Six in the evening, some days after Monday 1 June 2026. Day 0 begins a week. */
export const at = (day: number, seconds = 0, hour = 18): number => new Date(2026, 5, 1 + day, hour, 0, seconds).getTime();

/** One solve as the review would report it. */
export function solveOf(truth: Truth, id: string, when: number, random: Random, bad: Partial<Record<StepReport['step'], number>> = {}): SolveReport {
  let end = 0;
  let lost = 0;
  const steps: StepReport[] = [];
  const add = (step: StepReport['step'], seeing: number, turning: number, turns: number, cases?: StepReport['cases'], rotations?: number) => {
    // Now and then something slips or locks up.
    const mishap = random() < 0.04 ? 2_000 + 4_000 * random() : 0;
    turning += mishap + (bad[step] ?? 0);
    end += seeing + turning;
    steps.push({ step, end: Math.round(end), seeing: Math.round(seeing), turning: Math.round(turning), turns, ...(rotations !== undefined && { rotations }), ...(cases?.length && { cases }) });
  };
  const { cross, pairs } = truth;
  const crossTurns = Math.max(4, Math.round(about(cross.turns, 0.15, random)));
  add('cross', about(cross.stopMs, 0.5, random), crossTurns * about(cross.turnMs, 0.15, random), crossTurns);

  // The first pair is found during the cross by whoever looks ahead, and the last has little to choose from.
  [1.2, 1.1, 0.95, 0.75].forEach((place) => {
    const it = random() < 0.75 ? PAIR_CASES[Math.floor(random() * PAIR_CASES.length)] : null;
    const slow = it && truth.slow.get(it.id);
    const best = it?.turns ?? Math.round(PAIR_TURNS);
    const turns = Math.max(3, Math.round(best + about(pairs.extra + 0.5, 0.5, random) - 0.5 + (slow?.extra ?? 0)));
    // A quarter of them for each pair, more or less: none for this one, or one, or two.
    const each = truth.rotations === undefined ? undefined : truth.rotations / 4;
    const rotations = each === undefined ? undefined : Math.floor(each) + Number(random() < each % 1);
    const seeing = about(pairs.seeMs * place, 0.45, random) + (slow?.seeMs ?? 0) + (rotations ?? 0) * ROTATION_MS;
    const turning = turns * about(pairs.turnMs, 0.15, random);
    add('pair', seeing, turning, turns, it ? [{ item: it.id, ok: turns <= best + 2, seeing: Math.round(seeing), turning: Math.round(turning), turns }] : undefined, rotations);
  });

  /** One look at a case they know. It may go wrong first: that time is in none of the steps. */
  const look = (item: ItemId, cases: NonNullable<StepReport['cases']>[number][]) => {
    const it = truth.knows.get(item)!;
    const turns = turnsOf(item);
    const go = () => ({ seeing: Math.round(about(it.seeMs, 0.3, random)), turning: Math.round(turns * about(it.turnMs, 0.15, random)), turns });
    if (random() < it.wrong) {
      const failed = go();
      lost += failed.seeing + 2 * failed.turning;
      cases.push({ item, ok: false, slip: true, ...failed, turning: 2 * failed.turning });
    }
    const done = go();
    cases.push({ item, ok: true, ...done, alg: 'the usual' });
    return done;
  };
  const inLooks = (step: 'oll' | 'pll', items: readonly (ItemId | null)[], whole?: ItemId) => {
    const cases: NonNullable<StepReport['cases']>[number][] = [];
    const looks = items.flatMap((item) => (item ? [look(item, cases)] : []));
    const sum = (of: (one: typeof looks[number]) => number) => looks.reduce((total, one) => total + of(one), 0);
    const [seeing, turning, turns] = [sum((one) => one.seeing), sum((one) => one.turning), sum((one) => one.turns)];
    // In more looks than one, its own case is one they didn't know this time.
    if (whole && looks.length > 1) cases.push({ item: whole, ok: false, seeing, turning, turns, ...(step === 'oll' && { split: true }) });
    add(step, seeing, turning, turns, cases);
  };
  inLooks('oll', [drawn(EDGE_LOOKS, random), drawn(CORNER_LOOKS, random)], FULL_OLL[Math.floor(random() * FULL_OLL.length)]);

  const name = drawn<string | null>([...Object.entries(PLL_OF_72), [null, 1]], random);
  const perm: ItemId | null = name ? `pll:${name}` : null;
  if (!perm) add('pll', 0, 0, 0);
  else {
    const sits = truth.learning.get(perm) ?? 0;
    // One they're learning comes back to them in a solve only once it sits well, and slowly at first.
    if (!truth.knows.has(perm) && sits >= 5 && random() < 1 - Math.exp(-(sits - 3) / 3)) {
      const times = (truth.shown.get(perm) ?? 0) + 1;
      truth.shown.set(perm, times);
      truth.knows.set(perm, { seeMs: 2_800, turnMs: 420, wrong: 0.1 });
      inLooks('pll', [perm]);
      if (times < 2) truth.knows.delete(perm);
      else truth.learning.delete(perm);
    } else if (truth.knows.has(perm)) inLooks('pll', [perm]);
    else inLooks('pll', [DIAGONAL.has(name!) ? 'pll:Y' : 'pll:T', drawn(EDGES_AFTER, random)], perm);
  }
  return { id, at: new Date(when).toISOString(), time: Math.round(end + lost), steps };
}

/** Seconds a go takes on the clock, setting it up included: what the plan reckons with, more or less. */
const GO_SECONDS: Record<string, number> = { cross: 30, f2l: 20, oll: 20, pll: 20, 'look:first': 25, 'look:pairs': 45, 'look:ahead': 55 };
/** How much of the turning of the cube that's too much goes away with one back slot filled where it is. Made up, like the others. */
const BACK_RATE = 0.04;
export const secondsFor = (item: ItemId, random: Random): number => about(GO_SECONDS[item] ?? GO_SECONDS[kindOf(item)], 0.12, random);

/** How much of what's too much goes away with one go at it. Made up: see the top. */
const RATES = { cross: 0.03, look: 0.03, pair: 0.2, wrong: 0.15, see: 0.07, others: 0.01 };
const FINE = { stopMs: 300, crossTurns: 7.5, seeMs: 1_100 };
const towards = (value: number, fine: number, rate: number) => (value > fine ? value - rate * (value - fine) : value);

/** One go at a task, as this solver would do it. What they learn from it is added to the truth. `fine` is what looking for a pair may take. */
export function goAt(task: Task, truth: Truth, when: number, random: Random, fine: { pairSeeMs: number }): Attempt {
  const { item, mode } = task;
  const kind = kindOf(item);
  const go = (more: Partial<Attempt>): Attempt => ({
    item, at: new Date(when).toISOString(), day: dayOf(when), source: 'drill', mode, ok: true, helped: mode === 'learn', firstMs: 900, seeMs: 1_500, turnMs: 3_000, turns: 10, slips: 0, pauses: 0,
    ...(task.bpm !== undefined && { bpm: task.bpm }), ...more,
  });
  if (kind === 'cross') {
    const needs = Number(item.slice(6));
    const { cross } = truth;
    // An easy cross is planned sooner than the ones in solves.
    const planned = random() < Math.min(0.95, Math.max(0.1, 1.15 - cross.stopMs / 3_000 - (needs - 4) * 0.08));
    const turns = needs + (planned ? Math.round(random()) : 2 + Math.round(2 * random()) + Math.round(Math.max(0, cross.turns - 8) / 2));
    cross.stopMs = towards(cross.stopMs, FINE.stopMs, RATES.cross);
    cross.turns = towards(cross.turns, FINE.crossTurns, RATES.cross);
    return go({ seeMs: 9_000, turnMs: turns * cross.turnMs, turns, pauses: planned ? 0 : 1 + Math.round(random()) });
  }
  if (kind === 'look') {
    const { pairs } = truth;
    const over = Math.max(0, pairs.seeMs / fine.pairSeeMs - 1);
    const missed = Math.round(about(3 * over, 0.4, random));
    pairs.seeMs = towards(pairs.seeMs, 0.9 * fine.pairSeeMs, RATES.look);
    const turns = item === 'look:first' ? 14 : 32;
    return go({ seeMs: null, turnMs: (turns * 60_000) / (task.bpm ?? 60), turns, missed, pauses: missed });
  }
  if (item === BACK_SLOTS) {
    if (truth.rotations !== undefined) truth.rotations = towards(truth.rotations, 1.5, BACK_RATE);
    const turns = 8 + Math.round(random());
    return go({ seeMs: about(0.8 * truth.pairs.seeMs, 0.3, random), turnMs: turns * truth.pairs.turnMs, turns });
  }
  if (kind === 'f2l') {
    const slow = truth.slow.get(item);
    const best = info(item).turns ?? 7;
    const extra = mode === 'learn' ? 0 : Math.round(about(truth.pairs.extra + 0.5, 0.5, random) - 0.5 + (slow?.extra ?? 0));
    const turns = best + extra;
    const seeMs = about(0.7 * truth.pairs.seeMs, 0.3, random) + (slow?.seeMs ?? 0);
    if (slow) truth.slow.set(item, { extra: slow.extra * (1 - RATES.pair), seeMs: slow.seeMs * (1 - RATES.pair) });
    return go({ seeMs, turnMs: turns * truth.pairs.turnMs, turns });
  }
  const it = truth.knows.get(item);
  const turns = turnsOf(item);
  if (mode === 'learn') {
    if (!it) truth.learning.set(item, (truth.learning.get(item) ?? 0) + 1);
    else it.wrong *= 1 - RATES.wrong;
    return go({ seeMs: 2_000, turnMs: turns * 600, turns, slips: random() < 0.1 ? 1 : 0 });
  }
  if (it) {
    const ok = random() >= 0.7 * it.wrong;
    const seeMs = about(it.seeMs, 0.25, random);
    it.wrong *= 1 - RATES.wrong;
    it.seeMs = towards(it.seeMs, FINE.seeMs, RATES.see);
    for (const [other, one] of truth.knows) if (other !== item && kindOf(other) === kind) one.seeMs = towards(one.seeMs, FINE.seeMs, RATES.others);
    return go({ ok, seeMs, turnMs: turns * about(it.turnMs, 0.12, random) * (ok ? 1 : 2), turns: ok ? turns : turns + 6, ...(!ok && { slips: 1, mistake: { kind: 'turn' as const, step: 3 } }) });
  }
  const sits = truth.learning.get(item) ?? 0;
  const ok = random() < 1 - Math.exp(-sits / 2.5);
  truth.learning.set(item, sits + (ok ? 1.5 : 0.5));
  return go({ ok, seeMs: 2_500, turnMs: turns * 500, turns: ok ? turns : Math.ceil(turns / 2), ...(!ok && { slips: 1, mistake: { kind: 'turn' as const, step: 2 } }) });
}

/** A night's sleep: what's being learned fades a little. */
export function sleep(truth: Truth): void {
  for (const [item, sits] of truth.learning) truth.learning.set(item, 0.85 * sits);
}

/** A store that forgets when the test ends. */
const memory = (): Notes => ({
  notes: async () => [],
  saveNote: async (kind, data, id = '') => ({ id, kind, data, at: '' }) as never,
});

export interface Pretend {
  name: string;
  goalMs: number;
  truth: Truth;
  /** What the planted weakness is practised by. */
  onTarget: (go: Attempt, truth: Truth) => boolean;
  /** Makes it go away, as if it had been worked off. */
  fix?: (truth: Truth) => void;
}

export interface Go { item: ItemId; mode: Attempt['mode']; ok: boolean; seconds: number; part: SessionPart['part']; onTarget: boolean; isFine: boolean }
export interface SessionRecord {
  day: number;
  /** The one line above the button. */
  line: string;
  /** What the first plan of the day said, part by part. */
  plan: { part: SessionPart['part']; items: string; goes: number; seconds: number; why: string; spot?: string }[];
  /** Whether the weak points it works on are the same without the solves before the latest 25. */
  needsOld: boolean;
  goes: Go[];
  solves: number;
  week: WeekChoice | null;
  /** The perm the path is on, and how. */
  path: string;
  /** What each part of a solve really takes them once the day is over, in milliseconds. */
  usual: ReturnType<typeof usualOf>;
  /** How often they really turn the cube in F2L once the day is over, if a gyro sees them. */
  rotations?: number;
}

export interface RunOptions {
  days?: number;
  /** Solves a day besides those of the session, and how many days of them came before the first session. */
  solvesADay?: number;
  before?: number;
  minutes?: number;
  seed?: number;
  /** The day the planted weakness is taken away. */
  fixOn?: number;
  /** A day on which a step goes badly in this many solves, by so many milliseconds. */
  bad?: { day: number; solves: number; step: StepReport['step']; ms: number };
  /** No practice: only solves. */
  onlySolves?: boolean;
}

/** Is this practised although it's within what the goal allows? Reviews and new cases don't count: those are about memory. */
function isFineNow(go: Attempt, truth: Truth, goalMs: number): boolean {
  const usual = usualOf(truth);
  const kind = kindOf(go.item);
  if (kind === 'cross') return usual.cross <= SHARES.cross * goalMs;
  if (kind === 'look') return usual.finding <= SEEING * SHARES.f2l * goalMs;
  if (go.item === BACK_SLOTS) return (truth.rotations ?? 0) <= 2;
  if (kind === 'f2l') return (truth.slow.get(go.item)?.extra ?? 0) < 1 && usual.pairs <= (1 - SEEING) * SHARES.f2l * goalMs;
  const it = truth.knows.get(go.item);
  if (!it) return false;
  const step = kind as 'oll' | 'pll';
  const target = (SHARES[step] * goalMs) / (info(go.item).looks ?? 1);
  return it.wrong < 0.1 && it.seeMs + it.turnMs * turnsOf(go.item) <= target && usual[step] <= SHARES[step] * goalMs;
}

/** Days of solves and sessions for one pretend solver. Every plan comes from the app's own logic. */
export async function live(pretend: Pretend, options: RunOptions = {}): Promise<SessionRecord[]> {
  const { days = 21, solvesADay = 4, before = 10, minutes = 10, seed = 1, fixOn, bad, onlySolves = false } = options;
  const { truth, goalMs } = pretend;
  const random = seeded(seed);
  const said = new Set<ItemId>(TWO_LOOK_OLL);
  const log = await PracticeLog.open(memory());
  const reports: SolveReport[] = [];
  const fine = { pairSeeMs: (SEEING * SHARES.f2l * goalMs) / 4 };
  let solves = 0;
  const solve = (when: number, day: number) => {
    reports.push(solveOf(truth, `${pretend.name}-${solves++}`, when, random, bad?.day === day ? { [bad.step]: bad.ms } : {}));
  };
  const attempts = () => [...log.attempts, ...fromSolves(reports)].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  for (let day = -before; day < 0; day++) for (let i = 0; i < solvesADay + 2; i++) solve(at(day, i * 120, 12), day);

  let kept: WeekChoice | null = null;
  const records: SessionRecord[] = [];
  for (let day = 0; day < days; day++) {
    sleep(truth);
    if (fixOn === day) pretend.fix?.(truth);
    const extra = bad?.day === day ? bad.solves : solvesADay;
    for (let i = 0; i < extra; i++) solve(at(day, i * 120, 12), day);
    if (onlySolves) continue;

    let clock = at(day);
    const began = clock;
    const done: SessionPart['part'][] = [];
    /** Everything `Training` works out before it asks for a plan. */
    const facts = (some: readonly SolveReport[] = reports) => {
      const goes = some === reports ? attempts() : [...log.attempts, ...fromSolves(some)].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      const skills = skillsOf(CATALOGUE, goes, goalMs, clock, said);
      const path = pathOf('pll', { catalogue: CATALOGUE, skills, said });
      const held = new Set([...heldBack(path), ...waiting({ catalogue: CATALOGUE, reports: some })]);
      const cases = (['oll', 'pll'] as const).flatMap((step): Focus[] => focusOn(step, {
        catalogue: CATALOGUE, attempts: goes, reports: some, skills, records: recordsOf(CATALOGUE, goes, skills, said, clock), knows: said, goalMs, held,
      }));
      return { goes, skills, path, cases };
    };
    const planNow = (some: readonly SolveReport[] = reports, week = kept) => {
      const { goes, path, cases } = facts(some);
      const focus = week && weekFocus(week, some, goalMs, cases);
      return planSession({
        minutes, now: clock, catalogue: CATALOGUE, attempts: goes, reports: some, goalMs, knows: said, spots: log.spots, secondsPerGo: (what) => log.secondsPerGo(what),
        spent: (clock - began) / 60_000, done, path, ...(focus && !focus.isMet && { week: { spot: focus.spot, ...(focus.item && { item: focus.item }) } }),
      });
    };

    const first = facts();
    kept = chooseWeek(reports, goalMs, clock, kept?.week === weekOf(clock) ? kept : null, first.cases);
    const now = first.path.find(({ is }) => is === 'now');
    const weak = (parts: readonly SessionPart[]) => parts.flatMap(({ part, spot, items }) => (part === 'weak' || part === 'crosses' ? [`${spot ?? part} ${[...new Set(items)].join(' ')}`] : [])).join('; ');
    const record: SessionRecord = {
      day, line: sessionLine(planNow(), CATALOGUE, goalMs), goes: [], solves: 0, week: kept, path: now ? `${now.item.slice(4)} ${now.phase}` : '', usual: usualOf(truth),
      plan: planNow().map(({ part, items, goes, seconds, why, spot }) => ({ part, items: [...new Set(items)].join(' '), goes, seconds, why, ...(spot && { spot }) })),
      needsOld: weak(planNow(reports.slice(-25))) !== weak(planNow()),
    };

    for (let guard = 0; guard < 40; guard++) {
      const [part] = planNow();
      if (!part) break;
      if (part.part === 'solves') {
        solve(clock, day);
        record.solves++;
        clock += reports.at(-1)!.time + 40_000;
      } else {
        const { goes, skills } = facts();
        const knows = new Set(CATALOGUE.map(({ id }) => id).filter((id) => isKnown(skills.get(id)!, said)));
        const next = tasksFor(part, { now: clock, skills, knows, attempts: goes, bpm: 60 });
        const save = log.begin(part.part === 'crosses' ? 'weak' : part.part, part.spot);
        const mine: Attempt[] = [];
        for (let task = next(mine); task && mine.length < 30; task = next(mine)) {
          const seconds = secondsFor(task.item, random);
          clock += seconds * 1_000;
          const isFine = (part.part === 'weak' || part.part === 'crosses') && isFineNow({ item: task.item } as Attempt, truth, goalMs);
          const go = goAt(task, truth, clock, random, fine);
          mine.push(go);
          void save(go);
          record.goes.push({ item: go.item, mode: go.mode, ok: go.ok, seconds, part: part.part, onTarget: pretend.onTarget(go, truth), isFine });
        }
      }
      done.push(part.part);
    }
    record.usual = usualOf(truth);
    if (truth.rotations !== undefined) record.rotations = truth.rotations;
    records.push(record);
  }
  return records;
}

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);
export const secondsOf = (goes: readonly Go[], which: (go: Go) => boolean = () => true): number => sum(goes.filter(which).map(({ seconds }) => seconds));
/** The part of practice, solves left out, that `which` goes took. Null with no practice. */
export function share(records: readonly SessionRecord[], which: (go: Go) => boolean): number | null {
  const all = sum(records.map(({ goes }) => secondsOf(goes)));
  return all ? sum(records.map(({ goes }) => secondsOf(goes, which))) / all : null;
}
export const percent = (part: number | null): string => (part === null ? '–' : `${Math.round(100 * part)}%`);
