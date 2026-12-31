import { describe, expect, it, vi } from 'vitest';
import {
  Averages, type Reviewed, STEP_NAMES, type StepName, Summaries, addsUp, afterSolve, formatDay,
  practiceDays, stepAim, stepAverages, stepChanges, stepChart, timeChanges, timeChart, timeOf, towardsTarget, usualSteps, whatChanged,
} from '../src/progress';
import { stretch } from '../src/progress/trends';
import type { StepSummary, StepTotals } from '../src/review';
import type { Solve } from '../src/solve/solve';

const NOW = new Date(2026, 11, 30, 21);

/** Always the same numbers, so a failure can be repeated. */
function dice(seed: number) {
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed + 0.5) / 2 ** 32;
  };
  return { next, normal: () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next()) };
}

const USUAL: Record<StepName, [thinking: number, turning: number]> = { cross: [2, 5], f2l: [12, 15], oll: [3, 5], pll: [3, 5] };
type Slopes = Partial<Record<StepName, [thinking: number, turning: number]>>;
/** Seconds more or less than usual, that many days ago. */
type Level = (ago: number) => number;

/** A made-up solver with good and bad days. `change` is what really changed: seconds a month
 *  for parts of steps, or a level over time for all pauses in F2L. Turns stay the same, so
 *  turning gets faster, unless `turnsASecond` is fixed. */
function someone(seed: number, change: Slopes | Level = {}, span = 80, turnsASecond: number | null = null, rest: (ago: number) => boolean = () => false): Reviewed[] {
  const extra = (name: StepName, p: 0 | 1, ago: number) =>
    (typeof change !== 'function' ? -(change[name]?.[p] ?? 0) * ago / 30 : name === 'f2l' && p === 0 ? change(ago) : 0);
  const { next, normal } = dice(seed * 7919);
  const solves: Reviewed[] = [];
  for (let ago = span; ago >= 0; ago--) {
    if (next() < 0.5 || rest(ago)) continue;
    const mood = normal() * 0.04;
    const moods = STEP_NAMES.map(() => mood + normal() * 0.04);
    for (let i = 0, count = 5 + Math.floor(next() * 20); i < count; i++) {
      const steps = Object.fromEntries(STEP_NAMES.map((name, s) => {
        const part = (p: 0 | 1) => Math.round(1_000 * Math.max(0.2, USUAL[name][p] + extra(name, p, ago)) * Math.exp(moods[s] + normal() * 0.25));
        const [thinking, turning] = [part(0), part(1)];
        return [name, { thinking, turning, turns: turnsASecond ? Math.round(turning * turnsASecond / 1_000) : 9 + Math.floor(next() * 3) }];
      })) as Record<StepName, StepTotals>;
      const id = `${seed}-${ago}-${i}`;
      const time = STEP_NAMES.reduce((sum, name) => sum + timeOf(steps[name]), 0);
      const at = new Date(2026, 11, 30 - ago, 18, i).toISOString();
      solves.push({
        solve: { id, at, time, penalty: '', scramble: '', turns: 40, thinking: 0, complete: true, updatedAt: 1, deletedAt: null },
        steps: { ...steps, id, version: 1, pairs: [steps.f2l], mistakes: [], cases: [] },
      });
    }
  }
  return solves;
}
const averagesOf = (reviewed: Reviewed[]) => new Averages(reviewed.map(({ solve }) => solve));
const said = (reviewed: Reviewed[]) => whatChanged(averagesOf(reviewed), reviewed, NOW);

describe('what changed', () => {
  it('uses the right margins for few days (from published tables of Student’s t)', () => {
    for (const [days, two, wide] of [[6, 2.447, 3.707], [10, 2.228, 3.169], [20, 2.086, 2.845], [60, 2.0, 2.66]]) {
      expect(stretch(1.96, days)).toBeCloseTo(two, 1.9);
      expect(Math.abs(stretch(2.5758, days) - wide)).toBeLessThan(0.02);
    }
  });

  it('is rarely claimed when nothing did', () => {
    const claims = Array.from({ length: 60 }, (_, i) => said(someone(i + 1))).filter(Boolean);
    // One in 20 is allowed, give or take. Looking at single solves instead of days claims one in five or so.
    expect(claims.length).toBeLessThanOrEqual(5);
  }, 20_000);

  it('is found when it’s real, with its cause', () => {
    const texts = Array.from({ length: 20 }, (_, i) => said(someone(i + 1, { f2l: [-3, 0] }))?.text ?? '');
    const right = texts.filter((text) => /^F2L is about [\d.]+ s faster than (a month|\d weeks|2 months) ago(, mostly from shorter pauses)?\.$/.test(text));
    expect(right.length).toBeGreaterThanOrEqual(18);
    expect(right.filter((text) => text.includes('shorter pauses')).length).toBeGreaterThanOrEqual(12);
  });

  it('is true of the time it names, however the change came about', () => {
    const levels: Record<string, Level> = {
      'faster until 45 days ago, then flat': (ago) => Math.max(0, ago - 45) / 4.5,
      'faster until 30 days ago, then flat': (ago) => Math.max(0, ago - 30) / 7.5,
      'faster until 30 days ago, then 2 s slower': (ago) => (ago > 30 ? (ago - 30) / 6 : 2 - ago / 15),
      'faster until 35 days ago, then 3 s slower': (ago) => (ago > 35 ? (ago - 35) / 4 : 3 - ago * 3 / 35),
      'flat, then faster for 20 days': (ago) => Math.min(0, ago / 20 - 1) * 3,
      'one jump, 50 days ago': (ago) => (ago > 50 ? 6 : 0),
      'faster, and all lost again': (ago) => 3 * Math.cos(2 * Math.PI * ago / 88),
    };
    const DAYS: Record<string, number> = { 'a month': 30, '2 months': 61 };
    for (const [name, level] of Object.entries(levels)) {
      const around = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => level(from + i)).reduce((a, b) => a + b, 0) / (to - from + 1);
      const wrong: string[] = [];
      let steady = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const text = said(someone(seed, level, 88))?.text ?? '';
        if (/steady/i.test(text)) steady++;
        const [, claim, way, when] = /about ([\d.]+) s (faster|slower) than (.+) ago/.exec(text) ?? [];
        if (!claim) continue;
        const days = DAYS[when] ?? 7 * parseInt(when, 10);
        const truth = around(0, 13) - around(days - 10, days + 10);
        if (way !== (truth < 0 ? 'faster' : 'slower') || Math.abs(Math.abs(truth) - Number(claim)) > 2.5) wrong.push(`${text} Really ${truth.toFixed(1)}.`);
      }
      expect({ name, steady, wrong: wrong.length > 1 ? wrong : [] }).toEqual({ name, steady: 0, wrong: [] });
    }
  }, 20_000);

  it('never blames or praises a month without solves', () => {
    const texts = Array.from({ length: 20 }, (_, i) => said(someone(i + 1, (ago) => (ago < 30 ? 8 : 0), 85, null, (ago) => ago > 9 && ago < 55))?.text ?? '');
    expect(texts.filter((text) => /^F2L is about \d+ s slower than 2 months ago/.test(text)).length).toBeGreaterThanOrEqual(8);
    expect(texts.filter((text) => /a month ago|weeks ago/.test(text))).toEqual([]);
    // Stopped two weeks ago: there's no "now" to compare with.
    expect(said(someone(1, { f2l: [-8, 0] }, 60, null, (ago) => ago < 12))).toBeNull();
  });

  it('isn’t good news about one step when the whole solve got slower', () => {
    let slower = 0;
    // Among these are some where F2L is certainly faster than a month ago, and the whole solve slower than two.
    for (let seed = 36; seed <= 65; seed++) {
      const reviewed = someone(seed, { cross: [0, 1.6], f2l: [-3, 0], oll: [0, 1.7], pll: [0, 1.9] });
      const { month, twoMonths } = timeChanges(averagesOf(reviewed).solves, NOW);
      if (![month, twoMonths].some((change) => change && change.by > Math.max(500, change.wideMargin))) continue;
      slower++;
      expect(said(reviewed)?.kind).toBe('slower');
    }
    expect(slower).toBeGreaterThanOrEqual(5);
  });

  it('isn’t old good news when things have been getting worse since', () => {
    const texts = Array.from({ length: 30 }, (_, i) => said(someone(i + 1, (ago) => (ago > 35 ? (ago - 35) / 3 : 5 - ago / 7), 88))?.text ?? '');
    // Still true, so it's fine when the last month was close, but it shouldn't be what's usually said.
    expect(texts.filter((text) => text.includes('faster')).length).toBeLessThanOrEqual(8);
  });

  it('says so when something got slower, and when everything got faster', () => {
    const most = (texts: (string | undefined)[], right: RegExp) => expect(texts.filter((text) => right.test(text ?? '')).length).toBeGreaterThanOrEqual(texts.length * 0.7);
    const ten = (...rest: [Slopes, number?, number?]) => Array.from({ length: 10 }, (_, i) => said(someone(i + 1, ...rest))?.text);
    most(ten({ cross: [0, 2] }), /^The cross is about [\d.]+ s slower than .+ ago, mostly from turning slower\.$/);
    most(ten({ cross: [0, -2] }, 80, 2), /^The cross is about [\d.]+ s faster than .+ ago, mostly from fewer turns\.$/);
    most(ten({ cross: [-0.6, -0.6], f2l: [-1, -1], oll: [-0.8, -0.8], pll: [-0.8, -0.8] }), /^About \d+ s faster than .+ ago\.$/);
  });

  it('is measured close to the truth', () => {
    const changes = Array.from({ length: 30 }, (_, i) => timeChanges(someone(i + 1, { f2l: [-2, -2] }).map(({ solve }) => solve), NOW));
    for (const [period, days] of [['month', 30], ['twoMonths', 61]] as const) {
      // The last two weeks are a week ago on average.
      const truth = -4_000 * (days - 6.5) / 30;
      const found = changes.flatMap(({ [period]: change }) => change ?? []);
      expect(found.length).toBeGreaterThanOrEqual(25);
      expect(Math.abs(found.reduce((sum, { by }) => sum + by, 0) / found.length - truth)).toBeLessThan(700);
      expect(found.filter(({ by, margin }) => Math.abs(by - truth) <= margin).length).toBeGreaterThanOrEqual(found.length * 0.85);
      for (const { ago } of found) expect(Math.abs(ago - days)).toBeLessThan(10);
    }
  });

  it('isn’t guessed from too little or from long ago', () => {
    const reviewed = someone(1, { f2l: [-6, 0] });
    expect(said(reviewed.slice(-50))).toBeNull();
    expect(said([])).toBeNull();
    expect(whatChanged(averagesOf(reviewed), reviewed, new Date(2027, 0, 20))).toBeNull();
    // Two long days of practice a month ago aren't enough to go by.
    const twoDays = someone(1, { f2l: [-6, 0] }).filter(({ solve: { at } }, i, { [i - 1]: before }) => at > '2026-12-15' || before?.solve.at.slice(0, 10) === at.slice(0, 10));
    const days = [...new Set(twoDays.map(({ solve }) => solve.at.slice(0, 10)).filter((day) => day > '2026-11-19' && day < '2026-12-11'))];
    const few = twoDays.filter(({ solve }) => !days.slice(2).includes(solve.at.slice(0, 10)));
    expect(timeChanges(averagesOf(twoDays).solves, NOW).month).not.toBeNull();
    expect(timeChanges(averagesOf(few).solves, NOW).month).toBeNull();
    // Someone who started 26 days ago has no solves from a month ago.
    expect(said(someone(6, { f2l: [-14, 0] }, 26))?.text).toMatch(/^F2L is about \d s faster than 3 weeks ago/);
  });

  it('leaves out imported solves without a date', () => {
    const { solves } = averagesOf(someone(4));
    const undated = Array.from({ length: 300 }, (_, i) => ({ ...solves.at(-20)!, id: `cstimer-0-${i}`, time: 90_000 }));
    expect(timeChanges([...solves, ...undated], NOW)).toEqual(timeChanges(solves, NOW));
  });

  it('leaves out skipped steps, and isn’t thrown by one interrupted solve', () => {
    const reviewed = someone(4);
    const { oll } = stepChanges(reviewed, NOW);
    const none = { thinking: 0, turning: 0, turns: 0 };
    const last = reviewed[reviewed.length - 1];
    const later = (id: string, change: Partial<StepSummary>, time = last.solve.time): Reviewed =>
      ({ solve: { ...last.solve, id, time }, steps: { ...last.steps, ...change } });
    expect(stepChanges([...reviewed, later('skip', { oll: none })], NOW).oll).toEqual(oll);
    const [before, after] = [reviewed, [...reviewed, later('phone', {}, 600_000)]].map((list) => timeChanges(averagesOf(list).solves, NOW).month!);
    expect(Math.abs(after.by - before.by)).toBeLessThan(500);
  });
});

describe('steps', () => {
  it('have a usual time each, which paces the ring', () => {
    const usual = usualSteps(someone(5))!;
    expect(Math.abs(usual.f2l.middle - 27_000)).toBeLessThan(5_000);
    expect(usual.cross.low).toBeLessThan(usual.cross.high);
    expect(usual.pairs).toHaveLength(4);
    expect(usualSteps(someone(5).slice(-4))).toBeNull();
  });

  it('say what to get one to, and whether that’s mostly looking or turning', () => {
    const reviewed = someone(6);
    /** The same solves, with one part of F2L always alike: nothing to win there. */
    const alike = (part: 'thinking' | 'turning') => reviewed.map(({ solve, steps }) => ({ solve, steps: { ...steps, f2l: { ...steps.f2l, [part]: 13_000 } } }));
    expect(stepAim(reviewed, 'f2l', 20_000)!.time).toBe(20_000);
    expect(stepAim(alike('turning'), 'f2l', 20_000)!.mostly).toBe('looking');
    expect(stepAim(alike('thinking'), 'f2l', 20_000)!.mostly).toBe('turning');
    // It's there already.
    expect(stepAim(reviewed, 'f2l', 40_000)).toBeNull();
    // Too few to say how, and then too few to say anything.
    expect(stepAim(reviewed.slice(0, 19), 'f2l', 20_000)).toEqual({ time: 20_000, mostly: null });
    expect(stepAim(reviewed.slice(0, 4), 'f2l', 20_000)).toBeNull();
  });

  it('are kept, and worked out again only when the version changes', async () => {
    const reviewed = someone(7).slice(-120);
    const solves = reviewed.map(({ solve }) => solve);
    const steps = new Map(reviewed.map((one) => [one.solve.id, one.steps]));
    const disk = new Map<string, unknown>();
    const cache = { setting: async <T>(key: string) => structuredClone(disk.get(key)) as T | undefined, set: async (key: string, value: unknown) => { disk.set(key, structuredClone(value)); } };
    const recording = async (id: string) => ({ id, start: '', turns: '', times: [], tilt: [], cube: '' });
    const broken = solves[100].id;
    const work = vi.fn((solve: Solve) => (solve.id === broken ? null : steps.get(solve.id)!));

    const first = new Summaries(cache, recording, work, 1);
    await first.load(solves);
    await first.catchUp(solves, () => false);
    // Newest first, and only as far back as there's no gap.
    expect(first.reviewed(solves).map(({ solve }) => solve.id)).toEqual(solves.slice(-50).filter(({ id }) => id !== broken).map(({ id }) => id));
    await first.catchUp(solves);
    expect(work).toHaveBeenCalledTimes(120);

    const second = new Summaries(cache, recording, work, 1);
    await second.load(solves);
    expect(second.missing(solves)).toEqual([]);
    expect(second.reviewed(solves)).toEqual(reviewed.filter(({ solve }) => solve.id !== broken));
    const newer = new Summaries(cache, recording, work, 2);
    await newer.load(solves);
    expect(newer.missing(solves)).toHaveLength(120);
  });

  it('keeps how often the cube was turned for solves that have it, and reads those kept before without it', async () => {
    const reviewed = someone(9).slice(-6);
    const solves = reviewed.map(({ solve }) => solve);
    const withGyro = (steps: StepSummary, each: number): StepSummary => {
      const turned = (step: StepSummary['cross'], rotations: number) => ({ ...step, rotations });
      return { ...steps, cross: turned(steps.cross, 0), f2l: turned(steps.f2l, each * steps.pairs.length), oll: turned(steps.oll, 0), pll: turned(steps.pll, 1), pairs: steps.pairs.map((pair) => turned(pair, each)), mistakes: steps.mistakes.map((one) => turned(one, 0)) };
    };
    // Every other solve was made with a gyro.
    const steps = new Map(reviewed.map(({ solve, steps: plain }, i) => [solve.id, i % 2 ? plain : withGyro(plain, i)]));
    const disk = new Map<string, unknown>();
    const cache = { setting: async <T>(key: string) => structuredClone(disk.get(key)) as T | undefined, set: async (key: string, value: unknown) => { disk.set(key, structuredClone(value)); } };
    const recording = async (id: string) => ({ id, start: '', turns: '', times: [], tilt: [], cube: '' });
    const first = new Summaries(cache, recording, (solve) => steps.get(solve.id)!, 1);
    await first.catchUp(solves);
    const second = new Summaries(cache, recording, () => null, 1);
    await second.load(solves);
    const read = second.reviewed(solves);
    expect(read.map((one) => one.steps)).toEqual(solves.map(({ id }) => steps.get(id)));
    expect(read.map((one) => one.steps.f2l.rotations === undefined)).toEqual([false, true, false, true, false, true]);
    expect(read[4].steps.pairs[0].rotations).toBe(4);
    // What a version before this one kept has two lists for each solve, and still reads.
    for (const [key, chunk] of disk) disk.set(key, { ...(chunk as object), steps: Object.fromEntries(Object.entries((chunk as { steps: Record<string, unknown[]> }).steps).map(([id, kept]) => [id, kept.slice(0, 2)])) });
    const older = new Summaries(cache, recording, () => null, 1);
    await older.load(solves);
    expect(older.reviewed(solves).map((one) => one.steps.f2l)).toEqual(reviewed.map((one) => one.steps.f2l));
  });

  it('must add up to the whole solve', () => {
    const [{ solve, steps }] = someone(8);
    expect(addsUp(solve, steps)).toBe(true);
    expect(addsUp({ ...solve, time: solve.time + 40 }, steps)).toBe(false);
    expect(addsUp(solve, { ...steps, pairs: [] })).toBe(false);
    // What went into a mistake is part of the solve too.
    const mistakes = [{ thinking: 2_000, turning: 3_000, turns: 9 }];
    expect(addsUp(solve, { ...steps, mistakes })).toBe(false);
    expect(addsUp({ ...solve, time: solve.time + 5_000 }, { ...steps, mistakes })).toBe(true);
  });
});

describe('after a solve', () => {
  const HOUR = 3_600_000;
  const plain = (times: number[], hoursApart = 1, penalty: Solve['penalty'] = '') => new Averages(times.map((time, i) => ({
    id: `s${i}`, at: new Date(NOW.getTime() - (times.length - i) * hoursApart * HOUR).toISOString(), time, penalty: i === times.length - 1 ? penalty : '',
    scramble: '', turns: 0, thinking: 0, complete: false, updatedAt: 1, deletedAt: null,
  })));
  const wave = (count: number) => Array.from({ length: count }, (_, i) => 50_100 + (i % 5 - 2) * 2_000);

  it('one thing is said, the best news first', () => {
    expect(afterSolve(plain([...wave(25), 45_260]))).toEqual({ kind: 'best', text: 'Your fastest solve, by 0.84.' });
    expect(afterSolve(plain([...wave(10), 47_000, 46_500, 49_000]))?.text).toBe('Your best average of 5, by 0.36.');
    expect(afterSolve(plain([45_000, ...wave(60), 45_500], 12))?.text).toBe('Your fastest in 4 weeks.');
    expect(afterSolve(plain([...wave(15), 44_900]))?.text).toBe('5.20 faster than usual');
    expect(afterSolve(plain([...wave(15), 49_000]))?.text).toBe('About usual');
    expect(afterSolve(plain([...wave(15), 61_000]))?.text).toBe('10.90 slower than usual');
  });

  it('nothing is said about a DNF or the first few solves', () => {
    expect(afterSolve(plain([...wave(25), 40_000], 1, 'DNF'))).toBeNull();
    expect(afterSolve(plain([50_000, 40_000]))).toBeNull();
    expect(afterSolve(new Averages())).toBeNull();
  });

  it('an average of 100 is news once a day at most, and only once it’s clearly better than before that day', () => {
    const times = Array.from({ length: 700 }, (_, i) => 60_000 - i * 15 + (i % 7) * 900);
    // 40 solves a day.
    const all = plain(times, 0.6).solves;
    const averages = new Averages();
    const news = all.flatMap((solve, i) => {
      averages.update(all.slice(0, i + 1));
      const [, by] = /of 100, by (.+)\.$/.exec(afterSolve(averages)?.text ?? '') ?? [];
      if (!by) return [];
      const day = new Date(solve.at).toDateString();
      const before = averages.bests(100).filter(({ at }) => new Date(at).toDateString() !== day).at(-1)!;
      expect(Number(by) * 1_000).toBe(before.value - averages.at(100)!);
      return [{ day, by: Number(by) }];
    });
    expect(news.length).toBeGreaterThanOrEqual(8);
    expect(new Set(news.map(({ day }) => day)).size).toBe(news.length);
    for (const { by } of news) expect(by).toBeGreaterThanOrEqual(0.3);
  });

  const DAY = 24;
  /** A fast solve, then 40 slower ones, then one in between. */
  const fastestIn = (days: number) => {
    const at = (ago: number) => new Date(NOW.getTime() - ago * DAY * HOUR).toISOString();
    const [base] = plain([1]).solves;
    return afterSolve(new Averages([
      { ...base, id: 'best', at: at(days + 9), time: 30_000 }, { ...base, id: 'fast', at: at(days + 1), time: 40_000 },
      ...Array.from({ length: Math.max(40, Math.ceil(days / 7)) }, (_, i, { length } = { length: Math.max(40, Math.ceil(days / 7)) }) => ({ ...base, id: `s${i}`, at: at(days * (1 - i / length)), time: 50_000 + i % 7 })),
      { ...base, id: 'new', at: at(0), time: 45_000 },
    ]))?.text;
  };

  it('never makes a longer time sound shorter', () => {
    expect([7, 13, 14, 59, 60, 61, 92, 729, 730, 731, 1_096].map(fastestIn)).toEqual([
      'a week', 'a week', '2 weeks', '8 weeks', '8 weeks', '2 months', '3 months', '23 months', '23 months', '2 years', '3 years',
    ].map((time) => `Your fastest in ${time}.`));
  });

  it('doesn’t count a break as time in which nothing was faster', () => {
    const [base] = plain([1]).solves;
    const at = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();
    const back = (days: number) => new Averages([
      ...Array.from({ length: 100 }, (_, i) => ({ ...base, id: `a${i}`, at: at((days + 80) * DAY - i), time: 45_000 + ((i * 7 + 4) % 10) * 1_000 })),
      ...Array.from({ length: 50 }, (_, i) => ({ ...base, id: `b${i}`, at: at(days * DAY * (1 - i / 50)), time: 56_000 + (i % 5) * 1_000 })),
      { ...base, id: 'new', at: at(0), time: 50_500 },
    ]);
    // Half of the solves before the break were faster than this one, but not the very last.
    expect(afterSolve(back(2))?.text).toBe('7.50 faster than usual');
    expect(afterSolve(back(15))?.text).toBe('Your fastest in 2 weeks.');
  });

  it('counts how often the next target was already met', () => {
    expect(towardsTarget(plain([...wave(47), 44_000, 43_000, 46_000]))).toEqual({ target: 45_000, text: '2 of your last 50 were under 45.' });
    expect(towardsTarget(plain(wave(50)))).toBeNull();
  });

  it('aims for a target that isn’t behind already', () => {
    const recent = Array.from({ length: 50 }, (_, i) => 42_000 + (i % 5) * 500);
    expect(towardsTarget(plain([...wave(100).map((time) => time + 6_000), ...recent]))).toBeNull();
    expect(towardsTarget(plain([...wave(100), ...recent.with(3, 39_000)]))).toEqual({ target: 40_000, text: '1 of your last 50 was under 40.' });
    // With fewer solves, both go by the last 12.
    expect(towardsTarget(plain([...wave(20).map((time) => time - 7_000), ...wave(12)]))).toBeNull();
  });
});

it('says where the time of the latest 50 goes, all of it', () => {
  const reviewed = someone(2);
  const average = stepAverages(reviewed)!;
  const latest = reviewed.slice(-50);
  const mean = (of: (one: (typeof latest)[number]) => number) => latest.reduce((sum, one) => sum + of(one), 0) / 50;
  expect(average.pll.thinking).toBeCloseTo(mean(({ steps }) => steps.pll.thinking));
  expect(average.f2l.turns).toBeCloseTo(mean(({ steps }) => steps.f2l.turns));
  const pairs = average.pairs.reduce((sum, { thinking, turning }) => sum + thinking + turning, 0);
  expect(pairs).toBeCloseTo(average.f2l.thinking + average.f2l.turning);
  expect(stepAverages(reviewed.slice(0, 4))).toBeNull();
  // What had to be done again is in none of the steps.
  expect(average.mistakes).toBeNull();
  const redo = (seconds: number) => ({ thinking: 400 * seconds, turning: 600 * seconds, turns: 20 });
  const slipped = reviewed.map((one, i) => (i % 25 ? one : { ...one, steps: { ...one.steps, mistakes: [redo(20), redo(10)] } }));
  expect(stepAverages(slipped)).toEqual({ ...average, mistakes: { count: 4, solves: 50, cost: 15_000 } });
  const all = stepAverages(reviewed, Infinity)!;
  expect(all.oll.turning).toBeCloseTo(reviewed.reduce((sum, { steps }) => sum + steps.oll.turning, 0) / reviewed.length);
});

it('says how often the cube is turned in F2L, going only by the solves a gyro saw', () => {
  const reviewed = someone(2).slice(-50);
  // No gyro, no figure: that isn't the same as never turning it.
  expect(stepAverages(reviewed)!.rotations).toBeNull();
  const seen = (count: number) => reviewed.map((one, i) => (i >= count ? one : { ...one, steps: { ...one.steps, f2l: { ...one.steps.f2l, rotations: i % 2 ? 6 : 3 }, pll: { ...one.steps.pll, rotations: 9 } } }));
  expect(stepAverages(seen(4))!.rotations).toBeNull();
  expect(stepAverages(seen(10))!.rotations).toEqual({ each: 4.5, solves: 10 });
});

describe('charts', () => {
  it('stay small, yet never lose a best', () => {
    const reviewed = Array.from({ length: 8 }, (_, i) => someone(i + 1, { f2l: [-2, 0] }, 1_000 - i)).reduce((a, b) => (a.length > b.length ? a : b));
    const averages = averagesOf(reviewed);
    const chart = timeChart(averages, { locale: 'en-GB' })!;
    expect(averages.solves.length).toBeGreaterThan(5_000);
    expect(chart.points).toHaveLength(200);
    expect(chart.line).toHaveLength(200);
    // Being the fastest of the first five is nothing.
    expect(chart.bests.map(({ id }) => id)).toEqual(averages.bests(1).filter(({ index }) => index >= 5).map(({ id }) => id));
    expect(chart.bests.at(-1)!.outside).toBe(false);
    for (const { x, y, id } of [...chart.points, ...chart.bests]) {
      expect(averages.solves[x - 1].id).toBe(id);
      expect(averages.at(1, x - 1)).toBe(y);
    }
    expect(chart.x.ticks.map(({ label }) => label)).toEqual(['2024', '2025', '2026'].slice(-chart.x.ticks.length));
    expect(averages.solves[chart.x.ticks.at(-1)!.at - 1].at.slice(0, 7)).toBe('2026-01');
  });

  it('have three to five round times and months that don’t touch', () => {
    const averages = averagesOf(someone(3));
    for (const last of [1, 5, 30, 200, Infinity]) {
      const { x, y, points } = timeChart(averages, { last, locale: 'en-GB' })!;
      expect(y.ticks.length).toBeGreaterThanOrEqual(3);
      expect(y.ticks.length).toBeLessThanOrEqual(5);
      expect(y.from).toBeLessThanOrEqual(Math.min(...points.map((point) => point.y)));
      x.ticks.slice(1).forEach((tick, i) => expect(tick.at - x.ticks[i].at).toBeGreaterThanOrEqual((x.to - x.from) / 8));
    }
    expect(timeChart(averages, { locale: 'en-GB' })!.x.ticks.map(({ label }) => label)).toEqual(['Oct', 'Nov', 'Dec']);
    // A day and its month take more room.
    const days = timeChart(plain(1, 300, 21), { locale: 'en-GB' })!.x;
    expect(days.ticks.length).toBeGreaterThanOrEqual(3);
    days.ticks.slice(1).forEach((tick, i) => expect(tick.at - days.ticks[i].at).toBeGreaterThanOrEqual((days.to - days.from) / 4));
    expect(timeChart(averages, { last: 200 })!.band).toEqual([]);
    expect(timeChart(new Averages())).toBeNull();
  });

  /** Solves that vary by 15%, on days that vary by 3%, around a level. */
  const plain = (seed: number, count: number, days: number, level: (done: number) => number = () => 50_000) => {
    const { normal } = dice(seed * 7919);
    let mood = 1;
    return new Averages(Array.from({ length: count }, (_, i) => {
      if (i % 25 === 0) mood = Math.exp(normal() * 0.03);
      const at = new Date(NOW.getTime() - days * (1 - (i + 1) / count) * 86_400_000).toISOString();
      return { ...someoneElse, id: `p${i}`, at, time: Math.round(level(i / count) * mood * Math.exp(normal() * 0.15)) };
    }));
  };
  const someoneElse = { penalty: '', scramble: '', turns: 0, thinking: 0, complete: false, updatedAt: 1, deletedAt: null } as const;
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

  it('show dots as fast and as spread out as the solves, and a band around 8 in 10 of them', () => {
    for (const count of [201, 300, 400, 600, 800, 1_200, 2_000]) {
      const [off, held] = [[] as number[], [] as number[]];
      for (let seed = 1; seed <= 6; seed++) {
        const averages = plain(seed, count, 60);
        const { points, band, y } = timeChart(averages)!;
        const times = averages.solves.map((_, i) => averages.at(1, i)!);
        off.push(middle(points.map((point) => point.y)) - middle([...times]));
        // Each solve against the band at the nearest place.
        held.push(times.filter((time, i) => {
          const { low, high } = band[Math.min(199, Math.floor((i + 0.5) * 200 / count))];
          return time >= low && time <= high;
        }).length / count);
        expect(band).toHaveLength(200);
        for (const { low, high } of band) expect(low < high && high <= y.to).toBe(true);
      }
      const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
      expect(Math.abs(mean(off))).toBeLessThan(500);
      expect(Math.abs(mean(held) - 0.8)).toBeLessThan(0.04);
    }
  });

  it('draw a calm line for someone who isn’t changing, and still follow a beginner', () => {
    for (const [count, last] of [[100, Infinity], [200, Infinity], [1_000, 100]]) {
      const swings = Array.from({ length: 30 }, (_, i) => {
        const line = timeChart(plain(i + 1, count, 60), { last })!.line.map(({ y }) => y);
        expect(line).toHaveLength(Math.min(count, last));
        return Math.max(...line) - Math.min(...line);
      });
      expect(middle(swings)).toBeLessThan(2_000);
    }
    const { line, band, y } = timeChart(plain(1, 3_000, 400, (done) => 45_000 + 75_000 * Math.exp(-4 * done)))!;
    // The first solves were spread out beyond the scale.
    expect(Math.max(...band.map(({ high }) => high))).toBe(y.to);
    expect(Math.abs(line[0].y - 120_000)).toBeLessThan(8_000);
    expect(Math.abs(line.at(-1)!.y - 46_400)).toBeLessThan(2_500);
    expect(timeChart(plain(1, 99, 60))!.line).toEqual([]);
  });

  it('never show a month twice without the year in between', () => {
    for (const days of [100, 370, 400, 450, 500, 549, 600, 900]) {
      const { ticks } = timeChart(plain(1, 1_500, days), { locale: 'en-GB' })!.x;
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      const seen = new Set<string>();
      for (const { label } of ticks) {
        if (/^\d{4}$/.test(label)) seen.clear();
        expect(seen.has(label)).toBe(false);
        seen.add(label);
      }
    }
    // 2026 is marked at its first solve.
    const averages = plain(1, 1_500, 400);
    const year = timeChart(averages, { locale: 'en-GB' })!.x.ticks.find(({ label }) => label === '2026')!;
    expect([averages.solves[year.at - 2], averages.solves[year.at - 1]].map(({ at }) => new Date(at).getFullYear())).toEqual([2025, 2026]);
  });

  it('show one step in a few columns, without the solves that skipped it', () => {
    const reviewed = someone(9).slice(-101);
    const none = { thinking: 0, turning: 0, turns: 0 };
    const skipped = reviewed.with(10, { ...reviewed[10], steps: { ...reviewed[10].steps, pll: none } });
    for (const name of STEP_NAMES) {
      const { x, y, columns } = stepChart(skipped, name, { goal: 40_000 })!;
      expect(columns).toHaveLength(16);
      expect([x.from, x.to, y.from]).toEqual([1, 102, 0]);
      expect(y.to).toBeGreaterThanOrEqual(40_000);
      columns.forEach(({ from, to, thinking, turning }, i) => {
        expect(from).toBe(i ? columns[i - 1].to : 1);
        const done = skipped.slice(from - 1, to - 1).map(({ steps }) => steps[name]).filter((step) => step !== none);
        expect(thinking).toBeCloseTo(done.reduce((sum, step) => sum + step.thinking, 0) / done.length);
        expect(turning).toBeCloseTo(done.reduce((sum, step) => sum + step.turning, 0) / done.length);
      });
    }
    // Of the latest only, numbered as before, with a gap where nobody did it.
    const few = stepChart(reviewed.with(98, { ...reviewed[98], steps: { ...reviewed[98].steps, pll: none } }), 'pll', { last: 5 })!;
    expect([few.x.from, few.x.to, few.columns.map(({ from }) => from)]).toEqual([97, 102, [97, 98, 100, 101]]);
    expect(stepChart([], 'pll')).toBeNull();
    expect(stepChart(skipped.slice(10, 11), 'pll')).toBeNull();
  });

  it('always have room for the goal', () => {
    const averages = plain(1, 300, 60);
    const without = timeChart(averages)!.y;
    const { y } = timeChart(averages, { goal: 20_000 })!;
    expect(without.from).toBeGreaterThan(20_000);
    expect(y.from).toBeLessThanOrEqual(20_000);
    expect(y.to).toBeGreaterThanOrEqual(without.to);
  });

  it('follow a straight line exactly', () => {
    const solves = averagesOf(someone(1)).solves.map((solve, i) => ({ ...solve, time: 60_000 - i * 10 }));
    const { line } = timeChart(new Averages(solves))!;
    for (const { x, y } of line) expect(y).toBeCloseTo(60_000 - (x - 1) * 10, 3);
  });
});

describe('days', () => {
  it('have plain names', () => {
    const day = (...date: [number, number, number]) => formatDay(new Date(...date, 23, 59), new Date(2026, 11, 30, 0, 1), 'en-GB');
    expect([day(2026, 11, 30), day(2026, 11, 29), day(2026, 11, 28), day(2026, 11, 24), day(2026, 11, 23), day(2025, 11, 12)])
      .toEqual(['Today', 'Yesterday', 'Monday', 'Thursday', '23 Dec', '12 Dec 2025']);
  });

  it('are counted by local date, also when the clocks change', () => {
    vi.stubEnv('TZ', 'America/New_York');
    try {
      // 1 November 2026 has 25 hours there, and 8 March 23.
      expect(new Date(2026, 10, 2).getTime() - new Date(2026, 10, 1).getTime()).toBe(25 * 3_600_000);
      const now = new Date(2026, 10, 4, 12);
      const times = [new Date(2026, 9, 31, 23, 30), new Date(2026, 10, 1, 23, 30), new Date(2026, 10, 2, 0, 5)].map((date, i) => ({ id: String(i), at: date.toISOString() }));
      const weeks = practiceDays(times, now, { weeks: 40 });
      expect(weeks).toHaveLength(40);
      const days = weeks.flat();
      expect(days.at(-1)!.date).toEqual(new Date(2026, 10, 4));
      expect(weeks.every(([first]) => first.date.getDay() === 1)).toBe(true);
      expect(days.filter(({ count }) => count).map(({ date }) => date.getDate())).toEqual([31, 1, 2]);
      expect(days.every(({ date }, i) => date.getHours() === 0 && (i === 0 || date > days[i - 1].date))).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('are shaded by a fixed amount of practice', () => {
    const times = [1, 9, 10, 24, 25, 49, 50, 200].flatMap((count, i) => Array.from({ length: count }, (_, n) => ({ id: `${i}-${n}`, at: new Date(2026, 11, 30 - i, 12).toISOString() })));
    expect(practiceDays(times, NOW, { weeks: 2 }).flat().reverse().slice(0, 9).map(({ shade }) => shade)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 0]);
  });
});
