import { describe, expect, it, vi } from 'vitest';
import {
  Averages, type Reviewed, STEP_NAMES, type Step, type StepName, Summaries, type StepSummary, addsUp, afterSolve, formatDay,
  practiceDays, stepChanges, stepChart, stepTargets, timeChange, timeChart, timeOf, towardsTarget, usualSteps, whatChanged,
} from '../src/progress';
import { stretch } from '../src/progress/trends';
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

/** A made-up solver with good and bad days. `slopes` is the real change, in seconds a month.
 *  Turns stay the same, so turning gets faster, unless `turnsASecond` is fixed. */
function someone(seed: number, slopes: Slopes = {}, span = 80, turnsASecond: number | null = null): Reviewed[] {
  const { next, normal } = dice(seed * 7919);
  const solves: Reviewed[] = [];
  for (let ago = span; ago >= 0; ago--) {
    if (next() < 0.5) continue;
    const mood = normal() * 0.04;
    const moods = STEP_NAMES.map(() => mood + normal() * 0.04);
    for (let i = 0, count = 5 + Math.floor(next() * 20); i < count; i++) {
      const steps = Object.fromEntries(STEP_NAMES.map((name, s) => {
        const part = (p: 0 | 1) => Math.round(1_000 * Math.max(0.2, USUAL[name][p] - (slopes[name]?.[p] ?? 0) * ago / 30) * Math.exp(moods[s] + normal() * 0.25));
        const [thinking, turning] = [part(0), part(1)];
        return [name, { thinking, turning, turns: turnsASecond ? Math.round(turning * turnsASecond / 1_000) : 9 + Math.floor(next() * 3) }];
      })) as Record<StepName, Step>;
      const id = `${seed}-${ago}-${i}`;
      const time = STEP_NAMES.reduce((sum, name) => sum + timeOf(steps[name]), 0);
      const at = new Date(2026, 11, 30 - ago, 18, i).toISOString();
      solves.push({
        solve: { id, at, time, penalty: '', scramble: '', turns: 40, thinking: 0, complete: true, updatedAt: 1, deletedAt: null },
        steps: { ...steps, id, version: 1, pairs: [steps.f2l] },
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
    let claims = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const remark = said(someone(seed, {}, 60));
      if (remark && remark.kind !== 'usual') claims++;
    }
    // One in 20 is allowed. A line through every single solve claims one in five or so.
    expect(claims).toBeLessThanOrEqual(9);
  }, 20_000);

  it('is found when it’s real, with its cause', () => {
    const texts = Array.from({ length: 20 }, (_, i) => said(someone(i + 1, { f2l: [-3, 0] }))?.text ?? '');
    const right = texts.filter((text) => /^F2L is about (2|2\.5|3|3\.5|4|5) s faster than a month ago(, mostly from shorter pauses)?\.$/.test(text));
    expect(right.length).toBeGreaterThanOrEqual(18);
    expect(right.filter((text) => text.includes('shorter pauses')).length).toBeGreaterThanOrEqual(12);
  });

  it('says so when something got slower, and when everything got faster', () => {
    expect(said(someone(3, { cross: [0, 2] }))?.text).toMatch(/^The cross is about [\d.]+ s slower than a month ago, mostly from turning slower\.$/);
    expect(said(someone(3, { cross: [0, -2] }, 80, 2))?.text).toMatch(/^The cross is about [\d.]+ s faster than a month ago, mostly from fewer turns\.$/);
    expect(said(someone(3, { cross: [-0.6, -0.6], f2l: [-1, -1], oll: [-0.8, -0.8], pll: [-0.8, -0.8] }))?.text)
      .toMatch(/^About \d s faster than a month ago\.$/);
  });

  it('is measured close to the truth', () => {
    const changes = Array.from({ length: 30 }, (_, i) => timeChange(someone(i + 1, { f2l: [-2, -2] }).map(({ solve }) => solve), NOW)!);
    const mean = changes.reduce((sum, { perMonth }) => sum + perMonth, 0) / changes.length;
    expect(Math.abs(mean + 4_000)).toBeLessThan(500);
    expect(changes.filter(({ perMonth, margin }) => Math.abs(perMonth + 4_000) <= margin).length).toBeGreaterThanOrEqual(25);
  });

  it('isn’t guessed from too little or from long ago', () => {
    const reviewed = someone(1, { f2l: [-6, 0] });
    expect(said(reviewed.slice(-50))).toBeNull();
    expect(said([])).toBeNull();
    expect(whatChanged(averagesOf(reviewed), reviewed, new Date(2027, 0, 20))).toBeNull();
    expect(said(someone(2, { f2l: [-8, 0] }, 25))?.text).toMatch(/3 weeks ago/);
  });

  it('leaves out skipped steps, and isn’t thrown by one interrupted solve', () => {
    const reviewed = someone(4);
    const { oll } = stepChanges(reviewed, NOW);
    const none = { thinking: 0, turning: 0, turns: 0 };
    const last = reviewed[reviewed.length - 1];
    const later = (id: string, change: Partial<StepSummary>, time = last.solve.time): Reviewed =>
      ({ solve: { ...last.solve, id, time }, steps: { ...last.steps, ...change } });
    expect(stepChanges([...reviewed, later('skip', { oll: none })], NOW).oll).toEqual(oll);
    const [before, after] = [reviewed, [...reviewed, later('phone', {}, 600_000)]].map((list) => timeChange(averagesOf(list).solves, NOW)!);
    expect(Math.abs(after.perMonth - before.perMonth)).toBeLessThan(500);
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

  it('share out a target by how much better each one can already be', () => {
    const reviewed = someone(6);
    for (const target of [45_000, 30_000]) {
      const targets = stepTargets(reviewed, target)!;
      expect(targets.map(({ name }) => name).sort()).toEqual([...STEP_NAMES].sort());
      expect(Math.abs(targets.reduce((sum, step) => sum + step.target, 0) - target)).toBeLessThanOrEqual(2);
      expect(targets.every((step) => step.target > 0 && step.target <= step.now)).toBe(true);
      expect(targets[0].name).toBe('f2l');
    }
    expect(stepTargets(reviewed, 80_000)).toBeNull();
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

  it('must add up to the whole solve', () => {
    const [{ solve, steps }] = someone(8);
    expect(addsUp(solve, steps)).toBe(true);
    expect(addsUp({ ...solve, time: solve.time + 40 }, steps)).toBe(false);
    expect(addsUp(solve, { ...steps, pairs: [] })).toBe(false);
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

  it('a slowly improving average of 100 is news once a day, not on every solve', () => {
    const times = Array.from({ length: 260 }, (_, i) => 60_000 - i * 20 + (i % 7) * 900);
    const all = plain(times, 0.05).solves;
    const news = all.map((_, i) => afterSolve(new Averages(all.slice(0, i + 1)))?.text ?? '').filter((text) => text.includes('of 100'));
    expect(news.length).toBeLessThanOrEqual(1);
  });

  it('counts how often the next target was already met', () => {
    expect(towardsTarget(plain([...wave(47), 44_000, 43_000, 46_000]))).toEqual({ target: 45_000, text: '2 of your last 50 were under 45.' });
    expect(towardsTarget(plain(wave(50)))).toBeNull();
  });
});

describe('charts', () => {
  it('stay small, yet never lose a best', () => {
    const reviewed = Array.from({ length: 8 }, (_, i) => someone(i + 1, { f2l: [-2, 0] }, 1_000 - i)).reduce((a, b) => (a.length > b.length ? a : b));
    const averages = averagesOf(reviewed);
    const chart = timeChart(averages, { locale: 'en-GB' })!;
    expect(averages.solves.length).toBeGreaterThan(5_000);
    expect(chart.points).toHaveLength(200);
    expect(chart.line).toHaveLength(200);
    expect(chart.bests.map(({ id }) => id)).toEqual(averages.bests(1).map(({ id }) => id));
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
    expect(timeChart(averages, { last: 200 })!.band).toEqual([]);
    expect(timeChart(new Averages())).toBeNull();
    expect(Object.values(stepChart(someone(3))!.lines).every((line) => line.length === 200)).toBe(true);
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
      const times = [new Date(2026, 9, 31, 23, 30), new Date(2026, 10, 1, 23, 30), new Date(2026, 10, 2, 0, 5)].map((date) => date.toISOString());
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
    const times = [1, 9, 10, 24, 25, 49, 50, 200].flatMap((count, i) => Array.from({ length: count }, () => new Date(2026, 11, 30 - i, 12).toISOString()));
    expect(practiceDays(times, NOW, { weeks: 2 }).flat().reverse().slice(0, 9).map(({ shade }) => shade)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 0]);
  });
});
