/**
 * How something new comes into practice: one thing a session, taken from what's due on a path, after the weak points and
 * never instead of them, then checked at growing gaps and drilled like anything else if it goes wrong. And that what's
 * picked comes from the solves on the device and nothing else: the pretend solvers that measure it live in the tests.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type Attempt, type CatalogueItem, type Easier, type ItemId, type SessionInput, type SessionPart, type SolveReport,
  FULL_OLL_UNDER_MS, pathOf, planSession, sessionLine, skillsOf, waiting,
} from '../src/training';
import { CATALOGUE, at, go, learned, solve, usual } from './training-bench';

const GOAL = 40_000;
const plan = (more: Partial<SessionInput> = {}) => planSession({ minutes: 10, now: at(20), catalogue: CATALOGUE, attempts: [], reports: usual(19), goalMs: GOAL, ...more });
const pathFor = (attempts: readonly Attempt[], more: { catalogue?: readonly CatalogueItem[]; day?: number; easier?: ReadonlyMap<ItemId, Easier> } = {}) => {
  const { catalogue = CATALOGUE, day = 20, easier } = more;
  return pathOf('pll', { catalogue, skills: skillsOf(catalogue, attempts, GOAL, at(day)), said: new Set(), ...(easier && { easier }) });
};
const names = (parts: readonly SessionPart[]) => parts.map(({ part }) => part);
const fresh = (parts: readonly SessionPart[]) => parts.filter(({ part }) => part === 'new').map(({ items }) => items[0]);
const seconds = (parts: readonly SessionPart[], which: (part: SessionPart) => boolean) => parts.filter(which).reduce((sum, part) => sum + part.seconds, 0);
const isWeak = ({ part }: SessionPart) => part === 'weak';

/** Without the one OLL that takes a single look. */
const PERMS = CATALOGUE.filter(({ id }) => id.startsWith('pll:'));
/** T and Ja are known. Jb is the next on the path, and H waits. */
const two = [...learned('pll:T', 1), ...learned('pll:Ja', 14)];
/** Every step within what 40 seconds allows. */
const fine = (day: number, count = 5, from = 0) => Array.from({ length: count }, (_, i) => solve(from + i, day, 4.6, [1.8, 1.7, 1.7, 1.7], [3.5, 3.5, 3.5, 3.5], 6.2, 7));
/** As the solver this is for describes themselves: the cross and looking for pairs far over, the last layer fine. */
const theirs = (day: number, count = 5, from = 0) => Array.from({ length: count }, (_, i) => solve(from + i, day, 8, [3.5, 3, 3, 2.5], [3.6, 3.6, 3.6, 3.6], 6.2, 7));

describe('something new in a session', () => {
  it('is the one that’s due on the path, and comes after the weak points', () => {
    const path = pathFor(two);
    expect(path.map(({ item, is, phase }) => `${item.slice(4)} ${phase ?? is}`)).toEqual(['T known', 'Ja known', 'Jb new', 'H later']);
    const parts = plan({ attempts: two, path });
    expect(fresh(parts)).toEqual(['pll:Jb']);
    expect(names(parts)).toEqual(['weak', 'weak', 'weak', 'new', 'review', 'solves']);
    // Whatever the catalogue's order says, the one that waits on the path isn't begun.
    const hFirst = [...CATALOGUE].sort((a, b) => Number(b.id === 'pll:H') - Number(a.id === 'pll:H'));
    expect(fresh(plan({ attempts: two, catalogue: hFirst, path }))).toEqual(['pll:Jb']);
    expect(waiting({ catalogue: CATALOGUE, reports: usual(19), path })).toContain('pll:H');
  });

  it('never pushes the weak points out, and stays a small part beside them', () => {
    const reports = theirs(19);
    for (let minutes = 3; minutes <= 30; minutes++) {
      const parts = plan({ attempts: two, path: pathFor(two), reports, minutes });
      const [weak, added] = [seconds(parts, isWeak), seconds(parts, ({ part }) => part === 'new')];
      expect(weak, `${minutes} minutes`).toBeGreaterThan(0);
      expect(parts.filter(isWeak).every(({ spot }) => spot === 'cross' || spot === 'finding'), `${minutes} minutes`).toBe(true);
      if (!added) continue;
      // After every weak point, and never as long as they are.
      expect(names(parts).lastIndexOf('weak'), `${minutes} minutes`).toBeLessThan(names(parts).indexOf('new'));
      expect(added, `${minutes} minutes`).toBeLessThanOrEqual(weak / 2);
    }
    // In ten minutes: most of the practice is the cross and looking ahead, and the new perm takes under two minutes.
    const ten = plan({ attempts: two, path: pathFor(two), reports });
    const practice = seconds(ten, ({ part }) => part !== 'solves');
    expect(seconds(ten, isWeak) / practice).toBeGreaterThan(0.7);
    expect(seconds(ten, ({ part }) => part === 'new')).toBeLessThanOrEqual(100);
    expect(fresh(ten)).toEqual(['pll:Jb']);
  });

  it('is one thing a session and a day', () => {
    const path = pathFor(two);
    for (let minutes = 3; minutes <= 40; minutes++) expect(fresh(plan({ attempts: two, path, minutes })).length, `${minutes} minutes`).toBeLessThanOrEqual(1);
    // Once it's had its turn, nothing else new comes in this session.
    expect(fresh(plan({ attempts: two, path, spent: 5, done: ['weak', 'weak', 'weak', 'new'] }))).toEqual([]);
    // Three in a row today: whether it stuck shows tomorrow, and until then nothing else is begun, in a second session either.
    const begun = [...two, go('pll:Jb', 20, -30, { mode: 'learn', helped: true }), go('pll:Jb', 20, -29), go('pll:Jb', 20, -28), go('pll:Jb', 20, -27)];
    expect(pathFor(begun).find(({ is }) => is === 'now')).toMatchObject({ item: 'pll:Jb', phase: 'check' });
    expect(fresh(plan({ attempts: begun, path: pathFor(begun) }))).toEqual([]);
    const next = plan({ attempts: begun, path: pathFor(begun, { day: 21 }), now: at(21), reports: usual(20) });
    expect(fresh(next)).toEqual([]);
    expect(next.find(({ part }) => part === 'review')).toMatchObject({ items: expect.arrayContaining(['pll:Jb']), why: 'Did yesterday’s new one stick?' });
  });

  it('waits a day after the last one stuck', () => {
    // Jb: three in a row on day 17, right on day 18, and right again today.
    const stuck = [...two, ...learned('pll:Jb', 17)];
    const today = { attempts: stuck, now: at(20, 30), path: pathFor(stuck, { day: 20 }) };
    expect(today.path.find(({ is }) => is === 'now')).toMatchObject({ item: 'pll:H', phase: 'new' });
    expect(fresh(plan(today))).toEqual([]);
    expect(fresh(plan({ ...today, now: at(21), reports: usual(20) }))).toEqual(['pll:H']);
  });

  it('is nothing on a day with nothing due', () => {
    const all = ['pll:T', 'pll:Ja', 'pll:Jb', 'pll:H'].flatMap((id, i) => learned(id as ItemId, 1 + i));
    const path = pathFor(all);
    expect(path.every(({ is }) => is === 'known')).toBe(true);
    for (const minutes of [5, 10, 20, 40]) expect(fresh(plan({ attempts: all, path, minutes }))).toEqual([]);
    // Not even with nothing weak and all the time there is: then a session is real solves.
    const parts = plan({ catalogue: PERMS, attempts: all, path, reports: fine(19), minutes: 20 });
    expect(names(parts).filter((part) => part === 'new' || part === 'weak')).toEqual([]);
    expect(parts.at(-1)!.goes).toBeGreaterThanOrEqual(10);
  });

  it('holds for the cases of the two-look OLL as well: the one that isn’t known yet, and only that', () => {
    const twoLook: CatalogueItem[] = [{ id: 'oll:45', name: 'Line', share: 1 / 2, looks: 2 }, { id: 'oll:21', name: '21', share: 1 / 54, looks: 2 }];
    const catalogue = [...twoLook, ...CATALOGUE];
    const known = [...two, ...learned('oll:45', 3)];
    const path = pathFor(known, { catalogue });
    // OLL loses more in these solves than PLL, so its case comes first, and the perm that's next on its path waits for another day.
    const slowOll = Array.from({ length: 5 }, (_, i) => solve(i, 19, 7, [4.2, 3.4, 3, 2.2], [4, 4, 4, 4], 9, 7.5));
    const parts = plan({ catalogue, attempts: known, path, reports: slowOll });
    expect(fresh(parts)).toEqual(['oll:21']);
    expect(names(parts).lastIndexOf('weak')).toBeLessThan(names(parts).indexOf('new'));
    // Where PLL loses more, it's the perm.
    expect(fresh(plan({ catalogue, attempts: known, path }))).toEqual(['pll:Jb']);
    const both = [...known, ...learned('oll:21', 8)];
    expect(fresh(plan({ catalogue, attempts: both, path: pathFor(both, { catalogue }), reports: slowOll }))).toEqual(['pll:Jb']);
  });

  it('is never a whole OLL in one look while solves take over 40 seconds', () => {
    expect(FULL_OLL_UNDER_MS).toBe(40_000);
    const catalogue: CatalogueItem[] = [{ id: 'oll:45', name: 'Line', share: 1 / 2, looks: 2 }, ...CATALOGUE, { id: 'oll:33', name: '33', share: 1 / 54 }];
    const all = ['oll:45', 'pll:T', 'pll:Ja', 'pll:Jb', 'pll:H'].flatMap((id, i) => learned(id as ItemId, 1 + i));
    const path = pathFor(all, { catalogue });
    // 48 seconds, and OLL is what's furthest over: still nothing beyond two looks.
    const slowOll = Array.from({ length: 5 }, (_, i) => solve(i, 19, 5, [2.5, 2.5, 2.5, 2.5], [4, 4, 4, 4], 12, 7));
    for (const reports of [usual(19), slowOll]) {
      const parts = plan({ catalogue, attempts: all, path, reports, minutes: 20 });
      expect(fresh(parts)).toEqual([]);
      expect(parts.flatMap(({ items, focus = [] }) => [...items, ...focus.map(({ item }) => item)]).filter((item) => item === 'oll:33' || item === 'oll:27')).toEqual([]);
      expect([...waiting({ catalogue, reports, path })].sort()).toEqual(['oll:27', 'oll:33']);
    }
    // Under 40 seconds with OLL over what it may take, the next one is worth learning.
    const quick = Array.from({ length: 5 }, (_, i) => solve(i, 19, 4, [1.5, 1.5, 1.5, 1.5], [3, 3, 3, 3], 9, 6));
    expect(waiting({ catalogue, reports: quick, path }).size).toBe(0);
    expect(fresh(plan({ catalogue, attempts: all, path, reports: quick }))).toEqual(['oll:27']);
    // Too few solves to tell how fast they are: nothing beyond two looks either.
    expect([...waiting({ catalogue, reports: quick.slice(0, 2), path })].sort()).toEqual(['oll:27', 'oll:33']);
  });

  it('is an easier algorithm only once they chose it, and then that one is taught', () => {
    const alg = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const offered = pathFor(two, { easier: new Map([['pll:T', { alg, why: 'Fewer regrips' }]]) });
    expect(offered.find(({ is }) => is === 'now')).toMatchObject({ item: 'pll:T', phase: 'easier' });
    // Only offered: it holds nothing up, and the next perm is the new thing.
    expect(plan({ attempts: two, path: offered }).find(({ part }) => part === 'new')).toMatchObject({ items: ['pll:Jb'] });
    const taken = pathFor(two, { easier: new Map([['pll:T', { alg, why: 'Fewer regrips', taken: true }]]) });
    const part = plan({ attempts: two, path: taken }).find(({ part: name }) => name === 'new')!;
    expect(part).toMatchObject({ items: ['pll:T'], alg, why: 'An easier T: fewer regrips.' });
    expect(fresh(plan({ attempts: two, path: taken }))).toEqual(['pll:T']);
  });

  it('is checked at growing gaps once it has stuck, and drilled like any other when it goes wrong', () => {
    let attempts: Attempt[] = [...two];
    const seen: number[] = [];
    for (let day = 20; day < 120; day++) {
      const parts = plan({ attempts, now: at(day, 30), path: pathFor(attempts, { day }), reports: fine(day - 1) });
      const asked = parts.filter(({ part, items }) => (part === 'new' || part === 'review') && items.includes('pll:Jb'));
      if (asked.length) seen.push(day);
      // Everything that's asked goes right.
      attempts = [...attempts, ...parts.flatMap(({ part, items }, i) => (part === 'new'
        ? [go(items[0], day, i * 5, { mode: 'learn', helped: true }), go(items[0], day, i * 5 + 1), go(items[0], day, i * 5 + 2), go(items[0], day, i * 5 + 3)]
        : part === 'review' ? items.map((item, k) => go(item, day, i * 5 + k)) : []))];
    }
    const gaps = seen.slice(1).map((day, i) => day - seen[i]);
    // Learned, checked the next day and two days on, and after that less and less often.
    expect(seen.slice(0, 3)).toEqual([20, 21, 23]);
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
    expect(gaps.at(-1)).toBeGreaterThan(10);

    // Then it goes wrong in two solves of four: a short go at it as a weak point, after those that cost more, until it holds again.
    const inSolve = (day: number, ok: boolean) => go('pll:Jb', day, 0, { source: 'solve', ok, ...(!ok && { turnMs: 20_000 }) });
    const wrong = [...attempts, inSolve(120, true), inSolve(121, false), inSolve(122, true), inSolve(123, false)];
    const after = plan({ attempts: wrong, now: at(124), path: pathFor(wrong, { day: 124 }), reports: usual(123) });
    expect(after.filter(isWeak).map(({ spot }) => spot)).toEqual(['cross', 'finding', 'finding', 'pll']);
    expect(after.filter(isWeak).at(-1)).toMatchObject({ spot: 'pll', items: ['pll:Jb'], why: 'Jb went wrong 2 of the last 4 times.' });
    expect(after.filter(isWeak).at(-1)!.seconds).toBeLessThanOrEqual(100);
    const held = [...wrong, go('pll:Jb', 124, 1), go('pll:Jb', 124, 2), go('pll:Jb', 124, 3)];
    expect(plan({ attempts: held, now: at(125), path: pathFor(held, { day: 125 }), reports: usual(124) }).filter(isWeak).map(({ spot }) => spot)).toEqual(['cross', 'finding', 'finding']);
    // Wrong three times running, it's no longer known: it's learned again, as the one new thing of the day.
    const lost = [...attempts, inSolve(120, false), inSolve(121, false), inSolve(122, false)];
    const again = plan({ attempts: lost, now: at(123), path: pathFor(lost, { day: 123 }), reports: usual(122) });
    expect(again.find(({ part }) => part === 'new')).toMatchObject({ items: ['pll:Jb'], why: 'Jb isn’t solid yet.' });
    expect(again.filter(isWeak).flatMap(({ items }) => items)).not.toContain('pll:Jb');
  });
});

describe('the line that says what a session is for', () => {
  const line = (more: Partial<SessionInput>, shown?: 'cross') => sessionLine(plan(more), more.catalogue ?? CATALOGUE, shown);

  it('names the weak points and the new thing after them, without seconds: those are beside the steps', () => {
    expect(line({ attempts: two, path: pathFor(two), reports: theirs(19) })).toBe('The cross and finding pairs, then the Jb perm.');
    expect(line({ attempts: two, path: pathFor(two), reports: theirs(19), minutes: 4 })).toBe('Finding pairs.');
    const slowCross = Array.from({ length: 5 }, (_, i) => solve(i, 19, 9, [1.8, 1.7, 1.7, 1.7], [3.5, 3.5, 3.5, 3.5], 6.2, 7));
    expect(line({ attempts: [...two, ...learned('pll:Jb', 3), ...learned('pll:H', 4)], reports: slowCross })).toBe('The cross.');
    // Where the page points at that step already, there's nothing to add.
    expect(line({ attempts: [...two, ...learned('pll:Jb', 3), ...learned('pll:H', 4)], reports: slowCross }, 'cross')).toBe('');
    expect(line({ attempts: two, path: pathFor(two), reports: theirs(19) }, 'cross')).toBe('The cross and finding pairs, then the Jb perm.');
  });

  it('says which case goes wrong where that’s all there is, and is the new thing’s reason or nothing otherwise', () => {
    const bad = (day: number): Attempt => go('pll:T', day, 0, { source: 'solve', ok: false, turnMs: 20_000 });
    const all = [...two, ...learned('pll:Jb', 3), ...learned('pll:H', 4)];
    const right = (day: number): Attempt => go('pll:T', day, 0, { source: 'solve' });
    expect(line({ catalogue: PERMS, attempts: [...all, right(15), bad(16), right(17), bad(18)], reports: fine(19) })).toBe('T went wrong 2 of the last 4 times.');
    expect(line({ attempts: two, path: pathFor(two), reports: fine(19) })).toBe('Ja is solid, so here’s Jb.');
    // With only a perm to go over, its reason: which one it is stays unsaid.
    expect(line({ catalogue: PERMS, attempts: all, reports: fine(19) })).toBe('Last seen 16 days ago.');
    expect(line({ catalogue: PERMS, attempts: [...all, go('pll:T', 19)], reports: fine(19) })).toBe('');
    // Under 40 seconds with every perm known, the next thing is an OLL in one look.
    expect(line({ attempts: all, reports: fine(19) })).toBe('27 comes up once in 54 solves.');
    expect(line({ reports: [] })).toBe('T comes up once in 18 solves.');
  });
});

describe('what practice picks from', () => {
  const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []));
  const files = sources('src').map((path) => ({ path: path.replaceAll('\\', '/'), text: readFileSync(path, 'utf8') }));

  it('is the solves on the device: nothing in the app reads the pretend solvers, which live in the tests', () => {
    expect(files.length).toBeGreaterThan(100);
    const reaching = files.filter(({ text }) => /from\s+['"][^'"]*\/test\/|import\(\s*['"][^'"]*\/test\/|pretend-solvers|practice-picks|training-bench|practice-bench/.test(text));
    expect(reaching.map(({ path }) => path)).toEqual([]);
    // Made-up solves exist for the pretend cube of `?simulate` alone, which keeps its own store.
    const madeUp = files.filter(({ path, text }) => !path.endsWith('review/synthetic.ts') && /review\/synthetic|\.\/synthetic['"]/.test(text));
    expect(madeUp.map(({ path }) => path)).toEqual(['src/app/pretend.ts']);
    const app = files.find(({ path }) => path === 'src/app/app.ts')!.text;
    expect(app).toContain("new Store(simulate ? 'cube-coach-simulated' : 'cube-coach'");
    // And the part that chooses is told everything it knows: it reads no store, no clock of its own and no network.
    const choosing = files.filter(({ path }) => path.startsWith('src/training/'));
    expect(choosing.length).toBeGreaterThan(15);
    for (const { path, text } of choosing) expect(text, path).not.toMatch(/from\s+['"]\.\.\/(app|storage|review|pages)\/|indexedDB|localStorage|fetch\(/);
  });

  it('follows the solves it’s given, and moves on by itself as they change', () => {
    const spots = (reports: readonly SolveReport[], day = 20, attempts: readonly Attempt[] = two) => [...new Set(plan({ attempts, reports, now: at(day) }).filter(isWeak).map(({ spot }) => spot))];
    // Nothing is assumed about a solver without solves.
    expect(spots([])).toEqual([]);
    expect(spots(theirs(19))).toEqual(['cross', 'finding']);
    const lastLayer = Array.from({ length: 5 }, (_, i) => solve(i, 19, 4.6, [1.8, 1.7, 1.7, 1.7], [3.5, 3.5, 3.5, 3.5], 10, 12));
    // The perm they know takes twelve seconds in their solves: that's the case to work on.
    const slowT = [16, 17, 18].map((day) => go('pll:T', day, 0, { source: 'solve', seeMs: 5_000, turnMs: 7_000 }));
    expect(spots(lastLayer, 20, [...two, ...slowT])).toEqual(['pll']);
    // The cross comes within what it may take: twelve solves later it's no longer practised, and looking ahead still is.
    const crossFixed = (day: number, from: number) => Array.from({ length: 6 }, (_, i) => solve(from + i, day, 4.6, [3.5, 3, 3, 2.5], [3.6, 3.6, 3.6, 3.6], 6.2, 7));
    expect(spots([...theirs(19), ...crossFixed(20, 5), ...crossFixed(21, 11)], 22)).toEqual(['finding']);
    // And once that's within it too, there's no weak point left: the session is real solves.
    expect(spots([...theirs(19), ...fine(20, 6, 5), ...fine(21, 6, 11)], 22)).toEqual([]);
    // One bad evening among good days redirects nothing.
    const good = [16, 17, 18, 19].flatMap((day, i) => fine(day, 5, i * 5));
    expect(spots([...good, ...theirs(20, 5, 20)], 21)).toEqual([]);
    expect(spots([...good, ...theirs(20, 5, 20), ...theirs(21, 5, 25), ...theirs(22, 5, 30)], 23)).toEqual(['cross', 'finding']);
  });
});
