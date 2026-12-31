/**
 * What practice picks for pretend solvers with one planted weakness each, over a few made-up weeks. The numbers are
 * kept in `practice-picks.txt`: run this file to work them out again, and with `-u` to keep new ones.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BACK_SLOTS, type ItemId, kindOf } from '../src/training';
import { type Go, type Pretend, type SessionRecord, type Truth, live, percent, seeded, share, truthFor, usualOf } from './pretend-solvers';

vi.setConfig({ testTimeout: 120_000 });
// Which case comes next in a run is drawn by chance: the same every time here.
beforeAll(() => { vi.spyOn(Math, 'random').mockImplementation(seeded(11)); });
afterAll(() => { vi.restoreAllMocks(); });

const GOAL = 45_000;
/** Their own goal, further off. */
const FAR_GOAL = 40_000;
const SLOW_PAIR: ItemId = 'f2l:in-front/top-f';
const WRONG_OLL: ItemId = 'oll:27';
const NEXT_PERM: ItemId = 'pll:Jb';

const planted = (name: string, plant: (truth: Truth) => void, onTarget: Pretend['onTarget'], unplant: (truth: Truth, fine: Truth) => void): Pretend => {
  const truth = truthFor(GOAL);
  plant(truth);
  return { name, goalMs: GOAL, truth, onTarget, fix: (now) => unplant(now, truthFor(GOAL)) };
};
const isWeakPart = ({ part }: Go) => part === 'weak' || part === 'crosses';
const isLook = ({ item }: { item: ItemId }) => kindOf(item) === 'look';
const isCross = ({ item }: { item: ItemId }) => kindOf(item) === 'cross';
const isLastLayer = ({ item }: { item: ItemId }) => kindOf(item) === 'oll' || kindOf(item) === 'pll';

/** Each within what 45 seconds allows, but for one thing. */
const SINGLE: Record<string, () => Pretend> = {
  'long looks between pairs': () => planted('looks', (truth) => { truth.pairs.seeMs = 3_400; }, isLook, (truth, fine) => { truth.pairs.seeMs = fine.pairs.seeMs; }),
  'one slow pair case': () => planted('pair', (truth) => { truth.slow.set(SLOW_PAIR, { extra: 6, seeMs: 2_500 }); }, ({ item }) => item === SLOW_PAIR, (truth) => { truth.slow.clear(); }),
  'a cross with stops': () => planted('cross', (truth) => { truth.cross.stopMs = 3_000; truth.cross.turns = 11; }, isCross, (truth, fine) => { truth.cross = fine.cross; }),
  'an OLL that goes wrong': () => planted('oll', (truth) => { truth.knows.get(WRONG_OLL)!.wrong = 0.5; }, ({ item }) => item === WRONG_OLL, (truth) => { truth.knows.get(WRONG_OLL)!.wrong = 0.02; }),
  'slow to see the perm': () => planted('see', (truth) => { for (const [item, it] of truth.knows) if (kindOf(item) === 'pll') it.seeMs = 4_500; },
    ({ item }, truth) => kindOf(item) === 'pll' && truth.knows.has(item), (truth, fine) => { for (const [item, it] of truth.knows) if (kindOf(item) === 'pll') it.seeMs = fine.knows.get('pll:T')!.seeMs; }),
  'a perm still in two looks': () => planted('perm', () => {}, ({ item }) => item === NEXT_PERM, (truth, fine) => { truth.knows.set(NEXT_PERM, { ...fine.knows.get('pll:T')! }); truth.learning.delete(NEXT_PERM); }),
};

/** Everything 9% over: nothing stands out. */
const even = (): Pretend => ({ name: 'even', goalMs: GOAL, truth: truthFor(GOAL, { cross: 1.09, finding: 1.09, pairs: 1.09, oll: 1.09, pll: 1.09 }), onTarget: () => false });
/** As the user describes themselves: very weak at the cross and at looking for pairs, the two-look last layer fine. */
const theirs = (): Pretend => {
  const truth = truthFor(FAR_GOAL, { pairs: 1 });
  truth.cross = { ...truth.cross, stopMs: 2_800, turns: 11 };
  truth.pairs.seeMs = 3_200;
  return { name: 'theirs', goalMs: FAR_GOAL, truth, onTarget: (go) => isCross(go) || isLook(go) };
};
/** The other way round: the first two layers fine, the last layer far over. */
const lastLayer = (): Pretend => ({ name: 'last', goalMs: FAR_GOAL, truth: truthFor(FAR_GOAL, { oll: 1.7, pll: 1.7 }), onTarget: isLastLayer });

const DAYS = 21;
const FIX_ON = 14;
const whole = (truth: Truth) => (Object.values(usualOf(truth)).reduce((a, b) => a + b, 0) / 1_000).toFixed(0);
const pad = (text: string | number, width: number) => String(text).padEnd(width);
const row = (cells: readonly (string | number)[], widths: readonly number[]) => cells.map((cell, i) => pad(cell, widths[i])).join('').trimEnd();
const sessionsWith = (records: readonly SessionRecord[], which: (go: Go) => boolean) => records.filter(({ goes }) => goes.some(which)).length;
const said = (record: SessionRecord | undefined) => record?.line ?? '';

/** Everything this file found, to be written down at the end. */
const lines: string[] = [];

describe('what practice picks', () => {
  it('for one planted weakness: how soon, how much, and whether it leaves', async () => {
    const widths = [27, 6, 7, 8, 6, 12, 7, 6, 8, 5];
    lines.push('One planted weakness, everything else within a 45 s goal. 21 days, a 10-minute session a day, the weakness taken away on day 15.',
      'found: the first session with a go at it. share: of practice time on it, days 1-14 (solves left out). leads: sessions it began, of 14.',
      'lingers: sessions that still take it for a weak point in the week after it was gone, of 7. fine: time as a weak point on something that is within its target. old: sessions whose weak points differ without the solves before the latest 25, of 21.',
      '', row(['solver', 'pace', 'found', 'share', 'leads', 'lingers', 'fine', 'new', 'review', 'old'], widths));
    for (const [name, make] of Object.entries(SINGLE)) {
      const pretend = make();
      const pace = whole(pretend.truth);
      const records = await live(pretend, { days: DAYS, fixOn: FIX_ON });
      const [weak, fixed] = [records.filter(({ day }) => day < FIX_ON), records.filter(({ day }) => day >= FIX_ON)];
      const found = weak.findIndex(({ goes }) => goes.some((go) => go.onTarget)) + 1;
      lines.push(row([
        name, `${pace} s`, found || 'never', percent(share(weak, (go) => go.onTarget)), weak.filter(({ goes }) => goes[0]?.onTarget).length,
        `${sessionsWith(fixed, (go) => go.onTarget && isWeakPart(go))} (${percent(share(fixed, (go) => go.onTarget && isWeakPart(go)))})`, percent(share(records, (go) => go.isFine)),
        percent(share(records, (go) => go.part === 'new')), percent(share(records, (go) => go.part === 'review')), records.filter(({ needsOld }) => needsOld).length,
      ], widths));
      lines.push(`    day 1: ${records[0].plan.map(({ part, items, goes }) => `${part} ${items} x${goes}`).join(' | ')}`, `    says: ${said(records.find(({ goes }) => goes[0]?.onTarget)) || said(records[0]) || '(nothing)'}`);
    }
    expect(lines.length).toBeGreaterThan(6);
  });

  it('for what goes wrong in practice: whether it comes back, and at what gaps', async () => {
    let [wrong, later, soon] = [0, 0, 0];
    for (const make of Object.values(SINGLE)) {
      const records = await live(make(), { days: DAYS });
      records.forEach(({ goes }, session) => goes.forEach((go, i) => {
        if (go.ok || go.mode === 'learn') return;
        wrong++;
        if (goes.slice(i + 2).some(({ item }) => item === go.item)) later++;
        if (records.slice(session + 1, session + 4).some((next) => next.goes.some(({ item }) => item === go.item))) soon++;
      }));
    }
    const daysOf = (records: readonly SessionRecord[], item: ItemId) => records.filter(({ goes }) => goes.some((go) => go.item === item)).map(({ day }) => day + 1).join(' ');
    const perm = await live(SINGLE['a perm still in two looks'](), { days: 42 });
    const oll = await live(SINGLE['an OLL that goes wrong'](), { days: 42 });
    lines.push('', `Goes that went wrong in practice, all six solvers: ${wrong}. Back later in the same session, after something else: ${later}. Back within the next three days: ${soon}.`,
      `Days with a go at the perm that was new (Jb), of 42: ${daysOf(perm, NEXT_PERM)}`, `Days with a go at the OLL that went wrong (Sune), of 42: ${daysOf(oll, WRONG_OLL)}`);
    expect(wrong).toBeGreaterThan(0);
  });

  it('for whoever is weak at the cross and at finding pairs, and the other way round: where a session goes, week by week', async () => {
    const widths = [34, 8, 9, 9, 12, 6, 8, 16];
    lines.push('', 'Two solvers of about 50 s who want 40. Four weeks, nothing taken away: they get better only by practising.',
      'Share of practice time by week on the cross, on looking ahead, on pair cases, on the last layer as a weak point, on a new case and on reviews. Then what the cross and finding the pairs really take at the end of the week.',
      '', row(['solver, week', 'cross', 'looking', 'pairs', 'last layer', 'new', 'review', 'cross / finding'], widths));
    for (const [name, make] of [['weak cross and looking, last layer fine', theirs], ['first two layers fine, last layer weak', lastLayer]] as const) {
      const pace = whole(make().truth);
      const all = await live(make(), { days: 28 });
      const practice = (go: Go) => go.part === 'weak' || go.part === 'crosses';
      lines.push(`${name} (${pace} s)`);
      for (let week = 0; week < 4; week++) {
        const records = all.slice(7 * week, 7 * week + 7);
        const { usual } = records.at(-1)!;
        lines.push(row([
          `  week ${week + 1}`, percent(share(records, isCross)), percent(share(records, isLook)), percent(share(records, (go) => practice(go) && kindOf(go.item) === 'f2l')),
          percent(share(records, (go) => practice(go) && isLastLayer(go))), percent(share(records, (go) => go.part === 'new')), percent(share(records, (go) => go.part === 'review')),
          `${(usual.cross / 1_000).toFixed(1)} / ${(usual.finding / 1_000).toFixed(1)} s`,
        ], widths));
      }
      lines.push(`    day 1: ${all[0].plan.map(({ part, items, goes, seconds }) => `${part} ${items} x${goes} ${seconds}s`).join(' | ')}`, `    says: ${said(all[0]) || '(nothing)'}`,
        `    new things begun in 4 weeks: ${[...new Set(all.flatMap(({ goes }) => goes.filter(({ part }) => part === 'new').map(({ item }) => item.slice(4))))].join(' ') || 'none'}`,
        `    sessions with more than one new thing: ${all.filter(({ goes }) => new Set(goes.filter(({ part }) => part === 'new').map(({ item }) => item)).size > 1).length}`,
        `    sessions where the new thing came before the weak point: ${all.filter(({ goes }) => { const [fresh, weak] = [goes.findIndex(({ part }) => part === 'new'), goes.findIndex(practice)]; return fresh >= 0 && weak > fresh; }).length}`,
        `    sessions with a new thing and no weak point: ${all.filter(({ goes }) => goes.some(({ part }) => part === 'new') && !goes.some(practice)).length}`);
      if (make !== theirs) continue;
      const short = (await live(make(), { days: 7, minutes: 5 }));
      lines.push(`    in 5-minute sessions, week 1: cross ${percent(share(short, isCross))}, looking ${percent(share(short, isLook))}, new ${percent(share(short, (go) => go.part === 'new'))}, review ${percent(share(short, (go) => go.part === 'review'))}; sessions without cross or looking: ${short.filter(({ goes }) => !goes.some((go) => isCross(go) || isLook(go))).length} of 7`);
    }
    expect(lines.length).toBeGreaterThan(10);
  });

  it('with no clear weakness: what a session is made of', async () => {
    const records = await live(even(), { days: DAYS });
    const kinds = ['cross', 'look', 'f2l', 'oll', 'pll'] as const;
    lines.push('', `Everything 9% over a 45 s goal (${whole(even().truth)} s), 21 days. Share of practice time:`,
      `  ${kinds.map((kind) => `${kind} ${percent(share(records, (go) => (go.part === 'weak' || go.part === 'crosses') && kindOf(go.item) === kind))}`).join(', ')}, new ${percent(share(records, (go) => go.part === 'new'))}, review ${percent(share(records, (go) => go.part === 'review'))}`,
      `  what led each session: ${records.map(({ goes }) => (goes[0] ? kindOf(goes[0].item) : '-')).join(' ')}`);
    expect(records.length).toBe(DAYS);
  });

  it('after one bad day: whether the week is redirected', async () => {
    const run = (bad?: { day: number; solves: number; step: 'cross'; ms: number }) => live(SINGLE['long looks between pairs'](), { days: DAYS, ...(bad && { bad }) });
    const [plain, bad] = [await run(), await run({ day: 13, solves: 14, step: 'cross', ms: 6_000 })];
    const after = (records: readonly SessionRecord[]) => records.filter(({ day }) => day > 13);
    lines.push('', 'Long looks between pairs, and one bad Sunday (day 14) on which the cross took 6 s longer in each of 16 solves. The week after it:',
      `  sessions with the cross as a weak point: ${sessionsWith(after(bad), isCross)} of 7 (without the bad day: ${sessionsWith(after(plain), isCross)})`,
      `  share on the cross: ${percent(share(after(bad), isCross))}, on looking ahead: ${percent(share(after(bad), isLook))} (without the bad day: ${percent(share(after(plain), isCross))} and ${percent(share(after(plain), isLook))})`,
      `  what the week was about: ${after(bad)[0].week?.spot ?? 'nothing'} (without the bad day: ${after(plain)[0].week?.spot ?? 'nothing'})`);
    expect(bad.length).toBe(DAYS);
  });

  it('for whoever turns the cube during the pairs: beside cross and looking, and when it’s all there is', async () => {
    const isBack = ({ item }: { item: ItemId }) => item === BACK_SLOTS;
    /** The same solver as above, with what a gyro saw in their real solves: five rotations in F2L. */
    const theirsTurning = (): Pretend => { const one = theirs(); one.truth.rotations = 5; return { ...one, name: 'theirs-turning' }; };
    /** Everything within a 45 s goal, but for turning the cube eight times in F2L. */
    const rotator = (): Pretend => { const truth = truthFor(GOAL); truth.rotations = 8; return { name: 'rotator', goalMs: GOAL, truth, onTarget: isBack }; };
    const widths = [34, 8, 9, 12, 12, 6, 8, 22];
    lines.push('', 'Turning the whole cube during the pairs. The first is the solver above who is weak at the cross and at looking, with five rotations in F2L as a gyro would see them;',
      'the second is within a 45 s goal but for eight. Share of practice time by week, and how often they really turn the cube in F2L at the end of the week.',
      '', row(['solver, week', 'cross', 'looking', 'back slots', 'other weak', 'new', 'review', 'rotations in F2L'], widths));
    for (const [name, make] of [['weak cross and looking, 5 rotations', theirsTurning], ['all fine but 8 rotations', rotator]] as const) {
      const all = await live(make(), { days: 28 });
      const practice = (go: Go) => go.part === 'weak' || go.part === 'crosses';
      lines.push(name);
      for (let week = 0; week < 4; week++) {
        const records = all.slice(7 * week, 7 * week + 7);
        lines.push(row([
          `  week ${week + 1}`, percent(share(records, isCross)), percent(share(records, isLook)), percent(share(records, isBack)),
          percent(share(records, (go) => practice(go) && !isCross(go) && !isLook(go) && !isBack(go))), percent(share(records, (go) => go.part === 'new')), percent(share(records, (go) => go.part === 'review')),
          records.at(-1)!.rotations!.toFixed(1),
        ], widths));
      }
      const first = all.find(({ goes }) => goes.some(isBack));
      lines.push(`    day 1: ${all[0].plan.map(({ part, items, goes, seconds }) => `${part} ${items} x${goes} ${seconds}s`).join(' | ')}`, `    says: ${said(all[0]) || '(nothing)'}`,
        `    sessions with a back slot, of 28: ${sessionsWith(all, isBack)}; the first on day ${first ? first.day + 1 : 'never'}; sessions it began: ${all.filter(({ goes }) => goes[0] && isBack(goes[0])).length}`,
        `    before it: ${first?.plan.find(({ items }) => items === BACK_SLOTS)?.why || '(nothing)'}`,
        `    sessions without cross or looking, week 1: ${all.slice(0, 7).filter(({ goes }) => !goes.some((go) => isCross(go) || isLook(go))).length} of 7`);
    }
    expect(lines.length).toBeGreaterThan(20);
  });

  it('keeps the numbers', async () => {
    await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('./practice-picks.txt');
  });
});
