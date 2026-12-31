/**
 * What solves done someone's own way have to tell practice. Made-up solves in the shape that real ones showed: the top
 * edges with one move, the corners by doing Sune until they're done, the corners of the PLL with an A perm, and the
 * edges with a U perm that turns the front and the back together.
 */
import { describe, expect, it } from 'vitest';
import { catalogue } from '../src/app/coaches';
import { reportOf } from '../src/app/training';
import { SOLVING_HOLD, algTurns } from '../src/cube/hold';
import { SOLVED, applyTurns } from '../src/cube/state';
import { PLL as PLL_CASES, matchAlg, nameOfWay } from '../src/lastlayer';
import { FRONTS } from '../src/lastlayer/top';
import { summarise } from '../src/review';
import { type Manner, type Part, doing, perform, randomScramble, seeded, solution, solvedBy } from '../src/review/synthetic';
import {
  type Attempt, type ItemId, type SessionInput, type SessionPart, type SolveReport, focusOn, fromSolves, isKnown, pathOf, planSession, recordsOf, skillsOf,
} from '../src/training';
import { lastLayerLoss } from '../src/training/session';
import { at, go, solve } from './training-bench';

const CATALOGUE = catalogue();
const GOAL = 40_000;
const TWO_LOOK = CATALOGUE.filter(({ id, looks }) => id.startsWith('oll:') && looks === 2).map(({ id }) => id);

const SUNE = "R U R' U R U2 R'";
const ANTISUNE = "R U2 R' U' R U' R'";
const EDGES = "f R U R' U' f'";
const AA = "x R' U R' D2 R U' R' D2 R2 x'";
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
/** Theirs, for both directions: the right side, the top, then the front and the back together, and back. */
const UA = "R2 U' F B' R2 F' B U' R2";
const UB = "R2 U F B' R2 F' B U R2";

const QUICK: Manner = { stuck: 0, thinking: { oll: [800, 1_200], pll: [900, 1_500] } };

/** A whole solve whose last layer is done with exactly these algorithms, one look each. */
function solveWith(seed: number, oll: readonly string[], pll: readonly string[], day = 1): SolveReport {
  const random = seeded(seed);
  const parts: Part[] = [
    ...solution(applyTurns(SOLVED, randomScramble(random)), random).filter(({ kind }) => kind === 'cross' || kind === 'pair'),
    ...oll.map((alg): Part => ({ kind: 'oll', alg })), ...pll.map((alg): Part => ({ kind: 'pll', alg })),
  ];
  const { solve: made, recording } = perform(solvedBy(parts.map(({ alg }) => alg).join(' ')), parts, random, QUICK);
  return reportOf({ solve: { ...made, id: `made-${seed}`, at: at(day, seed) }, steps: summarise(made, recording)! });
}
const lastLayer = (report: SolveReport, step: 'oll' | 'pll') => report.steps.find((one) => one.step === step)!.cases ?? [];
const said = new Set<ItemId>(TWO_LOOK);
const skillsFrom = (goes: readonly Attempt[], day = 20) => skillsOf(CATALOGUE, goes, GOAL, at(day), said);

describe('a U perm that turns the front and the back together', () => {
  it('is on the list for both directions, whichever of the two sides the cube reports first, and as a slice', () => {
    for (const [id, alg, other, slice] of [['Ua', UA, "R2 U' B' F R2 B F' U' R2", "R2 U' S' U2 S U' R2"], ['Ub', UB, "R2 U B' F R2 B F' U R2", "R2 U S' U2 S U R2"]] as const) {
      const listed = PLL_CASES.find((c) => c.id === id)!.algs.at(-1)!;
      expect(listed.text).toBe(alg);
      for (const written of [alg, other, slice]) for (const hold of FRONTS) for (const top of ['', 'U ', "U' "]) {
        expect(matchAlg(algTurns(`${top}${written} U2`, hold)), `${top}${written}`).toMatchObject({ case: { id }, alg: { text: alg } });
      }
      expect(nameOfWay(slice)).toBe(alg);
      // As the cube sends a slice: its two sides at nearly the same moment.
      const { solve: made, recording } = doing(slice);
      expect(summarise(made, recording)!.cases.filter(({ step }) => step === 6)).toMatchObject([{ id, ok: true, alg }]);
    }
  });

  it('is credited as a look in a solve, so the perm is known and the path doesn’t teach it', () => {
    const reports = [solveWith(1, [SUNE], [AA, `U2 ${UA}`]), solveWith(2, [SUNE], [`U ${UB}`]), solveWith(3, [SUNE], [UA], 2)];
    expect(lastLayer(reports[0], 'pll')).toMatchObject([{ item: 'pll:Aa', ok: true, alg: AA }, { item: 'pll:Ua', ok: true, alg: UA }, { item: 'pll:Gb', ok: false, other: true, extra: 0 }]);
    expect(lastLayer(reports[1], 'pll')).toMatchObject([{ item: 'pll:Ub', ok: true, alg: UB }]);
    // Every one of these steps has a look that counts.
    for (const report of reports) expect(lastLayer(report, 'pll').some(({ ok }) => ok)).toBe(true);
    const skills = skillsFrom(fromSolves(reports));
    for (const item of ['pll:Ua', 'pll:Ub', 'pll:Aa'] as const) expect(isKnown(skills.get(item)!, said), item).toBe(true);
    expect(isKnown(skills.get('pll:Gb')!, said)).toBe(false);
    const path = pathOf('pll', { catalogue: CATALOGUE, skills, said });
    expect(path.filter(({ is }) => is === 'known').map(({ item }) => item).sort()).toEqual(['pll:Aa', 'pll:Ua', 'pll:Ub']);
    expect(path.find(({ is }) => is === 'now')!.item).not.toMatch(/pll:(Ua|Ub|Aa)/);
  });
});

describe('a case they say they know, done some other way in a solve', () => {
  // Headlights by Sune and then Antisune; a T met after the edges, and a bowtie with a sune three times over.
  const headlights = () => solveWith(11, [SUNE, `U ${ANTISUNE}`], [T]);
  const afterEdges = () => solveWith(12, [EDGES, SUNE, `U' ${ANTISUNE}`], [T]);
  const bowtie = () => solveWith(13, [SUNE, SUNE, SUNE], [T], 2);

  it('is a go that shows they don’t know it: the case the step began with, and one met on the way', () => {
    expect(lastLayer(headlights(), 'oll')).toMatchObject([{ item: 'oll:27', ok: true }, { item: 'oll:26', ok: true }, { item: 'oll:23', ok: false, other: true, extra: 1 }]);
    const edgesFirst = lastLayer(afterEdges(), 'oll');
    expect(edgesFirst.map(({ item, ok }) => `${item} ${ok}`)).toEqual(['oll:44 true', 'oll:27 true', 'oll:26 true', 'oll:24 false', 'oll:53 false']);
    // The T was there after the edges, and Sune isn't its algorithm. The case before the edges was only done in two looks, as it's meant to be.
    expect(edgesFirst[3]).toMatchObject({ other: true });
    expect(edgesFirst[3].split ?? edgesFirst[3].extra).toBeUndefined();
    expect(edgesFirst[4]).toMatchObject({ other: true, split: true, extra: 1 });
    expect(lastLayer(bowtie(), 'oll').map(({ item, ok, other }) => `${item} ${ok}${other ? ' other' : ''}`)).toEqual(['oll:27 true', 'oll:27 true', 'oll:27 true', 'oll:21 false other', 'oll:25 false other']);
    // None of it is a slip: no algorithm of theirs went wrong.
    for (const report of [headlights(), afterEdges(), bowtie()]) expect(lastLayer(report, 'oll').some(({ slip }) => slip)).toBe(false);
  });

  it('stops counting as known, and isn’t held against them as a mistake', () => {
    const reports = [headlights(), afterEdges(), bowtie(), { ...headlights(), id: 'again', at: at(3) }, { ...headlights(), id: 'and again', at: at(4) }];
    const goes = fromSolves(reports);
    const skills = skillsFrom(goes);
    for (const item of ['oll:23', 'oll:24', 'oll:25', 'oll:21'] as const) {
      expect(skills.get(item)).toMatchObject({ otherWay: true, state: 'new', goes: 0 });
      expect(isKnown(skills.get(item)!, said), item).toBe(false);
    }
    // What they do by its own algorithm is known, and what never came up is still their word.
    for (const item of ['oll:27', 'oll:26', 'oll:44', 'oll:22', 'oll:45'] as const) expect(isKnown(skills.get(item)!, said), item).toBe(true);
    const records = recordsOf(CATALOGUE, goes, skills, said, at(20));
    expect(records.get('oll:23')).toMatchObject({ standing: 'never', wrong: 0, times: 0 });
    expect(records.get('oll:27')!.standing).not.toBe('messy');
    // Once it's done by its own algorithm, that's known for good.
    const learnt = fromSolves([...reports, solveWith(14, ["R2 D R' U2 R D' R' U2 R'"], [T], 5)]);
    expect(isKnown(skillsFrom(learnt).get('oll:23')!, said)).toBe(true);
    // A go the app showed the turns for says nothing either way.
    const shown = goes.map((one) => ({ ...one, helped: true }));
    expect(isKnown(skillsFrom(shown).get('oll:23')!, said)).toBe(true);
  });

  it('is taught as something new instead of being quizzed', () => {
    const fine = (day: number, cases: SolveReport['steps'][number]['cases'] = []) => Array.from({ length: 5 }, (_, i) => {
      const report = solve(day * 10 + i, day, 4.6, [1.8, 1.7, 1.7, 1.7], [3.5, 3.5, 3.5, 3.5], 6.2, 7);
      return { ...report, steps: report.steps.map((step) => (step.step === 'oll' && !i ? { ...step, cases } : step)) };
    });
    const few = CATALOGUE.filter(({ id }) => ['oll:27', 'oll:23', 'pll:T'].includes(id));
    const known = [go('oll:27', 1), go('pll:T', 1)];
    const plan = (reports: readonly SolveReport[]) => planSession({ minutes: 15, now: at(20), catalogue: few, attempts: [...known, ...fromSolves(reports)], reports, goalMs: GOAL, knows: new Set<ItemId>(['oll:27', 'oll:23']) });
    const of = (parts: readonly SessionPart[], part: SessionPart['part']) => parts.filter((one) => one.part === part).flatMap(({ items }) => items);
    // Their word alone: it's checked like the others.
    const believed = plan(fine(19));
    expect(of(believed, 'review')).toContain('oll:23');
    expect(of(believed, 'new')).toEqual([]);
    // A solve showed it done by Sune and Antisune: it's the new thing, with its turns shown.
    const shown = plan(fine(19, [{ item: 'oll:27', ok: true, seeing: 900, turning: 1_500, turns: 7 }, { item: 'oll:23', ok: false, other: true, extra: 1, seeing: 2_000, turning: 4_200, turns: 15 }]));
    expect(of(shown, 'new')).toEqual(['oll:23']);
    expect(of(shown, 'review')).not.toContain('oll:23');
  });
});

describe('the one new thing', () => {
  const few = CATALOGUE.filter(({ id }) => ['oll:27', 'oll:25', 'oll:24', 'pll:T', 'pll:Y', 'pll:Aa'].includes(id));
  /** Solves with the cross and the pairs within what 40 seconds allows, and the last layer as given. */
  const solves = (oll: number, pll: number, more: Partial<Record<'oll' | 'pll', SolveReport['steps'][number]['cases']>> = {}) => Array.from({ length: 6 }, (_, i) => {
    const report = solve(i, 19, 4.6, [1.8, 1.7, 1.7, 1.7], [3.5, 3.5, 3.5, 3.5], oll, pll);
    return { ...report, steps: report.steps.map((step) => (step.step === 'oll' || step.step === 'pll' ? { ...step, ...(more[step.step] && { cases: more[step.step] }) } : step)) };
  });
  const known = [go('oll:27', 1), go('pll:Aa', 1)];
  /** The first of each step that isn't known, in the order they're learned. */
  const [nextOll, nextPll] = ['oll:', 'pll:'].map((kind) => few.find(({ id }) => id.startsWith(kind) && !known.some(({ item }) => item === id))!.id);
  const led = (item: ItemId, minute: number) => go(item, 18, minute, { mode: 'learn', helped: true });
  const fresh = (more: Partial<SessionInput>) => planSession({ minutes: 15, now: at(20), catalogue: few, attempts: known, reports: solves(6.2, 7), goalMs: GOAL, ...more })
    .filter(({ part }) => part === 'new').map(({ items }) => items[0]);

  it('comes from the step that loses more in a solve', () => {
    // 6.4 seconds are allowed for OLL and 7.2 for PLL.
    const loss = lastLayerLoss(solves(6.2, 11), GOAL);
    expect([loss.oll, Math.round(loss.pll)]).toEqual([0, 3_800]);
    expect(fresh({ reports: solves(6.2, 11) })).toEqual([nextPll]);
    expect(fresh({ reports: solves(9, 7) })).toEqual([nextOll]);
    // Neither loses anything: the order they're best learned in.
    expect(fresh({ reports: solves(6.2, 7) })).toEqual([few.find(({ id }) => id === nextOll || id === nextPll)!.id]);
  });

  it('finishes what was begun before anything else starts, and of two that were begun the one of that step', () => {
    const bowtie = [led('oll:25', 0)];
    const both = [...bowtie, led('pll:T', 1), led('pll:T', 2)];
    // Only the bowtie was begun: it's finished, though PLL loses more.
    expect(fresh({ attempts: [...known, ...bowtie], reports: solves(6.2, 11) })).toEqual(['oll:25']);
    // Both were begun: the perm, where PLL loses more, and the bowtie where OLL does.
    expect(fresh({ attempts: [...known, ...both], reports: solves(6.2, 11) })).toEqual(['pll:T']);
    expect(fresh({ attempts: [...known, ...both], reports: solves(9, 7) })).toEqual(['oll:25']);
  });

  it('counts the looks a step takes beyond two as part of what it loses', () => {
    // OLL is within its time, but takes a look too many in every solve: a third of its time. PLL is over by less than that.
    const threeLooks = [
      { item: 'oll:27' as ItemId, ok: true, seeing: 700, turning: 1_300, turns: 7 }, { item: 'oll:27' as ItemId, ok: true, seeing: 700, turning: 1_300, turns: 7 },
      { item: 'oll:25' as ItemId, ok: false, other: true, extra: 1, seeing: 2_000, turning: 4_000, turns: 21 },
    ];
    const loss = lastLayerLoss(solves(6, 8, { oll: threeLooks }), GOAL);
    expect(loss.oll).toBeCloseTo(3_000, -2);
    expect(loss.pll).toBeCloseTo(800, -2);
    expect(fresh({ reports: solves(6, 8, { oll: threeLooks }), attempts: [...known, ...fromSolves(solves(6, 8, { oll: threeLooks }))] })).toEqual([nextOll]);
    // Without the look too many, it's the perm.
    expect(fresh({ reports: solves(6, 8) })).toEqual([nextPll]);
  });
});

describe('a pair that came up once', () => {
  it('doesn’t lead the pairs to work on ahead of one that shows a habit', () => {
    const [once, often, ...others] = CATALOGUE.filter(({ id, turns }) => id.startsWith('f2l:') && (turns ?? 0) >= 7 && (turns ?? 0) <= 8).map(({ id }) => id);
    const met = (item: ItemId, minute: number, turns: number): Attempt => go(item, 10, minute, { source: 'solve', seeMs: 2_000, turnMs: turns * 400, turns });
    const goes = [
      met(once, 0, 26), ...[1, 2, 3, 4].map((minute) => met(often, minute, 12)),
      ...others.slice(0, 12).flatMap((item, i) => [met(item, 10 + 2 * i, 8), met(item, 11 + 2 * i, 8)]),
    ];
    const skills = skillsOf(CATALOGUE, goes, GOAL, at(20));
    const focus = focusOn('f2l', { catalogue: CATALOGUE, attempts: goes, reports: [], skills, records: new Map(), knows: new Set(), goalMs: GOAL });
    const order = focus.map(({ item }) => item);
    expect(order.indexOf(often)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(once)).toBeGreaterThan(order.indexOf(often));
    // Seen again, it's a habit as well, and the costlier of the two.
    const twice = focusOn('f2l', { catalogue: CATALOGUE, attempts: [...goes, met(once, 50, 26)], reports: [], skills, records: new Map(), knows: new Set(), goalMs: GOAL });
    expect(twice[0].item).toBe(once);
  });
});
