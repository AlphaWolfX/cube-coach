import { describe, expect, it } from 'vitest';
import { SOLVED, applyTurns, formatTurns, invertTurns, parseTurns } from '../src/cube/state';
import { SOLVING_HOLD, algTurns, heldText } from '../src/cube/hold';
import { countTurns } from '../src/solve/solve';
import { type Attempt, type ItemId, type Mode, algCoach, isClean, newCase, skillOf, usualWay } from '../src/training';
import { back, begins, join, routeOf, turnsOf } from '../src/training/route';
import {
  Bench, OLL, PLL, SIDES, TOPS, alwaysFrom, at, lastLayer, pairsDone, queue, run, settle, solution, solvedButTop, undoing, yellowUp,
} from './training-bench';

const goalOf = (item: ItemId) => (item.startsWith('pll') ? solvedButTop : yellowUp);
/** The turns that solve this case from here. Throws if the cube isn't at this case. */
const solutionOf = (item: ItemId, state: string) => solution(state, (item.startsWith('pll') ? PLL : OLL)[item.slice(4)], goalOf(item));
/** One algorithm for the edges or the first of two looks, and then another for what's left. */
const twoLooks = (state: string, first: readonly string[], second: readonly string[], done: (state: string) => boolean) =>
  TOPS.flatMap((top) => SIDES.flatMap((hold) => first.flatMap((one) => {
    const turns = [...algTurns(top, SOLVING_HOLD), ...algTurns(one, hold)];
    const between = applyTurns(state, formatTurns(turns));
    if (done(between)) return [];
    try { return [[...turns, ...solution(between, second, done)]]; } catch { return []; }
  })));

describe('comparing turns', () => {
  it('means the same cube, whatever cancels or changes places', () => {
    let x = 11;
    const random = (n: number) => (x = (x * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 300; i++) {
      const turns = parseTurns(Array.from({ length: 12 }, () => 'URFDLB'[random(6)] + ['', '2', "'"][random(3)]).join(' '));
      const route = routeOf(turns);
      expect(applyTurns(SOLVED, formatTurns(turnsOf(route)))).toBe(applyTurns(SOLVED, formatTurns(turns)));
      expect(join(route, back(route))).toEqual([]);
    }
    expect(routeOf(parseTurns("R L' R L'"))).toEqual(routeOf(parseTurns('L2 R2')));
  });

  it('follows half turns either way round, and slices in either order', () => {
    const starts = (done: string, whole: string) => begins(routeOf(parseTurns(done)), routeOf(parseTurns(whole)));
    expect(starts('R', 'R2 U')).toBe(true);
    expect(starts("R'", 'R2 U')).toBe(true);
    expect(starts("R'", 'R U')).toBe(false);
    expect(starts("L'", "R L' U")).toBe(true);
    expect(starts('R U', "R L' U")).toBe(false);
    expect(starts("R' L R' L", 'R2 L2 U')).toBe(true);
  });
});

describe('setting a case up', () => {
  it('never needs a scramble: each PLL is a few turns from a solved cube, from every side', () => {
    for (const [name, algs] of Object.entries(PLL)) {
      const ways = lastLayer.setups(`pll:${name}`, SOLVED);
      expect(new Set(ways.map((turns) => applyTurns(SOLVED, turns))).size).toBeGreaterThanOrEqual(name === 'H' || name === 'Na' || name === 'Nb' ? 4 : 8);
      expect(Math.min(...ways.map(countTurns))).toBeLessThanOrEqual(countTurns(algTurns(algs[0], SOLVING_HOLD)));
      for (const turns of ways) {
        const start = applyTurns(SOLVED, turns);
        expect(yellowUp(start) && !solvedButTop(start)).toBe(true);
        solution(start, algs, solvedButTop);
      }
    }
  });

  it('goes on from an unfinished cube when it can', () => {
    const ub = run(SOLVED, PLL.Ub[0]);
    const ways = lastLayer.setups('pll:Ua', ub);
    expect(ways.length).toBeGreaterThan(0);
    for (const turns of ways) solution(applyTurns(ub, turns), PLL.Ua, solvedButTop);
    // An OLL case can be set up on top of any PLL.
    const [turns] = lastLayer.setups('oll:27', ub);
    const start = applyTurns(ub, turns);
    expect(pairsDone(start) && !yellowUp(start)).toBe(true);
    solution(start, OLL[27], yellowUp);
  });

  it('leaves an OLL so that the way we teach it brings back the rest of the cube', () => {
    for (const [name, algs] of Object.entries(OLL)) {
      const ways = lastLayer.setups(`oll:${name}`, SOLVED);
      expect(ways.length).toBeGreaterThan(0);
      for (const turns of ways) solution(applyTurns(SOLVED, turns), algs.slice(0, 1), solvedButTop);
    }
  });

  it('is ready for the taught side while learning, and any side in a test', async () => {
    const bench = new Bench(queue(['pll:T', 'learn'], ['pll:Jb', 'help'], ...Array(8).fill(['pll:T', 'test'])));
    await bench.connect();
    await bench.setUp();
    expect(solvedButTop(run(bench.state, PLL.T[0]))).toBe(true);
    await bench.followHints();
    // There's more time to look at turns that were shown.
    await bench.wait(1_900);
    expect(bench.drill.phase).toBe('done');
    await bench.wait(200);
    await bench.setUp();
    expect(solvedButTop(run(bench.state, PLL.Jb[0]))).toBe(true);
    await bench.do(PLL.Jb[0]);
    const straight: boolean[] = [];
    for (let i = 0; i < 8; i++) {
      await bench.setUp();
      straight.push(solvedButTop(run(bench.state, PLL.T[0])));
      await bench.turn(solution(bench.state, PLL.T, solvedButTop));
    }
    expect(new Set(straight).size).toBe(2);
    expect(bench.saved.every(({ ok }) => ok)).toBe(true);
    expect(bench.paths).toBe(0);
  });

  it('stays short from one case to the next, OLLs before PLLs', async () => {
    const items = ['oll:27', 'oll:45', 'oll:33', 'oll:26', 'pll:Ub', 'pll:T', 'pll:Y'] as const;
    const bench = new Bench(queue(...items.map((item) => [item, 'test'] as const)));
    await bench.connect();
    for (const item of items) {
      expect(countTurns(await bench.setUp()), item).toBeLessThanOrEqual(18);
      await bench.turn(solutionOf(item, bench.state));
    }
    expect(bench.saved.map(({ item }) => item)).toEqual(items);
    expect(bench.paths).toBe(0);
  });

  it('asks for a new way after a lot of wrong turns, and for the shortest path from a scrambled cube', async () => {
    const bench = new Bench(queue(['pll:T', 'test']));
    await bench.do("R U F D2 L' B U R2 F'");
    await bench.connect();
    expect(bench.drill.phase).toBe('setup');
    expect(bench.paths).toBe(1);
    await bench.do("R U R' U R U R");
    expect(bench.drill.phase).toBe('setup');
    expect(bench.paths).toBe(2);
    await bench.setUp();
    expect(bench.drill.phase).toBe('ready');
    solution(bench.state, PLL.T, solvedButTop);
  });
});

describe('a go', () => {
  const ready = async (item: string, mode: Mode = 'test', setup?: string) => {
    const bench = new Bench(queue([item, mode], ['pll:Y', 'test']), SOLVED, setup ? alwaysFrom(setup) : lastLayer);
    await bench.connect();
    await bench.setUp();
    expect(bench.drill.phase).toBe('ready');
    return bench;
  };

  it('works for all 21 PLLs from every side, and stops the moment the cube is solved but for the top', async () => {
    for (const [name, algs] of Object.entries(PLL)) {
      const bench = await ready(`pll:${name}`);
      await bench.wait(1_000);
      await bench.turn(solution(bench.state, algs, solvedButTop), 200);
      const [go] = bench.saved;
      expect(solvedButTop(bench.state)).toBe(true);
      expect(go, name).toMatchObject({ ok: true, helped: false, slips: 0, pauses: 0, firstMs: 1_200 });
      expect(go.mistake).toBeUndefined();
      expect(go.own).toBeUndefined();
    }
  });

  it('counts turning the top as looking, and turning as the rest', async () => {
    const bench = await ready('pll:T', 'test', `${undoing(PLL.T[0])} U'`);
    await bench.do('U', 900);
    await bench.wait(500);
    await bench.do(PLL.T[0], 100);
    // The T has 14 turns, one of them a half turn, so 14 gaps after its first quarter turn.
    expect(bench.saved[0]).toMatchObject({ ok: true, firstMs: 900, seeMs: 900 + 500 + 100, turnMs: 14 * 100, turns: 15 });
  });

  it('takes any algorithm we know, and offers to keep one we don’t', async () => {
    const known = await ready('pll:Ua');
    await known.turn(solution(known.state, [PLL.Ua[1]], solvedButTop));
    expect(known.saved[0]).toMatchObject({ ok: true, slips: 0 });
    expect(known.saved[0].own).toBeUndefined();

    // Another way to do a T, which isn't on the list.
    const other = "R U R' U' R' F R2 U' R' U F' L' U L";
    const bench = await ready('pll:T');
    await bench.turn(solution(bench.state, [other], solvedButTop));
    expect(bench.saved[0]).toMatchObject({ ok: true, slips: 0, own: other });
    expect(usualWay([bench.saved[0], bench.saved[0]])).toMatchObject({ alg: other, times: 2, met: 0 });
  });

  it('notices a slip that’s taken back, and says it only when it happens again', async () => {
    const bench = new Bench(queue(['pll:T', 'help'], ['pll:T', 'help'], ['pll:T', 'help']));
    await bench.connect();
    const said: string[] = [];
    for (let i = 0; i < 3; i++) {
      await bench.setUp();
      await bench.do("R U R' U' R' F' F F R2 U' R' U' R U R' F'");
      said.push(bench.drill.remark);
    }
    expect(bench.saved.map(({ ok, slips, mistake }) => ({ ok, slips, mistake }))).toEqual(
      Array(3).fill({ ok: true, slips: 1, mistake: { kind: 'turn', step: 5, due: 'F', did: "F'" } }));
    expect(said).toEqual(['', 'It’s F there, not F\'.', 'It’s F there, not F\'.']);
  });

  it('knows the mirror case’s algorithm, and lets the solver finish with it', async () => {
    const bench = await ready('pll:Ua', 'test', undoing(PLL.Ua[0]));
    await bench.do(PLL.Ub[0]);
    expect(bench.drill.phase).toBe('turning');
    await bench.wait(1_600);
    expect(bench.saved[0]).toMatchObject({ ok: false, mistake: { kind: 'twin' } });
    expect(bench.drill.remark).toBe('Other way round. Do the same again and it’s solved.');
    await bench.wait(1_600);
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.guide.todo))).toBe(PLL.Ub[0]);
    await bench.do(PLL.Ub[0]);
    expect(solvedButTop(bench.state)).toBe(true);
    expect(bench.drill).toMatchObject({ phase: 'setup', task: { item: 'pll:Y' } });
  });

  it('tells a wrong angle from a wrong algorithm', async () => {
    const bench = await ready('pll:T', 'test', `${undoing(PLL.T[0])} U'`);
    await bench.do(PLL.T[0]);
    await bench.wait(1_600);
    expect(bench.saved[0]).toMatchObject({ ok: false, mistake: { kind: 'angle' } });
    expect(bench.drill.remark).toBe('Right one, wrong angle. Matching corners go on your left.');
  });

  it('doesn’t take a case solved with two algorithms for a known one', async () => {
    const edges = ['Ua', 'Ub', 'H', 'Z'].flatMap((name) => PLL[name][0]);
    const corners = [21, 22, 23, 24, 25, 26, 27].map((name) => OLL[name][0]);
    // OLL 10 takes 11 turns, and two algorithms can do it in 13, so it isn't the number of turns that gives it away.
    for (const [item, first, second] of [['pll:Jb', PLL.T, edges], ['oll:33', OLL[45], corners], ['oll:10', OLL[44], corners]] as const) {
      const saved: Attempt[] = [];
      for (let i = 0; i < 2; i++) {
        const bench = await ready(item);
        const [turns] = twoLooks(bench.state, first, second, goalOf(item)).toSorted((a, b) => a.length - b.length);
        await bench.turn(turns);
        expect(goalOf(item)(bench.state)).toBe(true);
        expect(bench.saved[0], item).toMatchObject({ ok: true, helped: false, mistake: { kind: 'long' } });
        expect(bench.drill.remark).toBe('Solved, but one algorithm does it all.');
        saved.push({ ...bench.saved[0], day: i });
      }
      expect(saved.some(isClean)).toBe(false);
      expect(skillOf({ id: item }, saved).state).toBe('learning');
      // Those turns aren't an algorithm to keep, either.
      expect(usualWay(saved).alg).toBeNull();
    }
  });

  it('shows every turn while learning, and the way back after a wrong one', async () => {
    const bench = await ready('pll:T', 'learn');
    const held = () => heldText(SOLVING_HOLD, formatTurns(bench.drill.hint));
    expect(held()).toBe(PLL.T[0]);
    await bench.do("R U R' U' R'");
    expect(held()).toBe("F R2 U' R' U' R U R' F'");
    await bench.do("F'");
    expect(bench.drill.wrong).toBe(true);
    // One turn takes it back, and then comes the right one.
    expect(held()).toBe("F F R2 U' R' U' R U R' F'");
    await bench.do('F');
    expect(bench.drill.wrong).toBe(false);
    await bench.wait(60_000);
    expect(bench.drill.phase).toBe('turning');
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true, mode: 'learn' });
  });

  it('shows turns in the order they’re written, also where two could change places', async () => {
    for (const name of ['Ga', 'Gb', 'Gc', 'Gd']) {
      const [text] = PLL[name];
      const bench = await ready(`pll:${name}`, 'learn');
      const turns = text.split(' ');
      for (let i = 0; i < turns.length; i++) {
        expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))).toBe(turns.slice(i).join(' '));
        await bench.do(turns[i]);
      }
      expect(bench.saved[0]).toMatchObject({ ok: true, slips: 0 });
    }
  });

  it('says which way it shows and how far along that is, in quarter turns, also after a wrong turn', async () => {
    const bench = await ready('pll:T', 'learn');
    expect(bench.drill.way).toEqual({ alg: 0, top: 0, front: SOLVING_HOLD.front, done: 0, from: bench.state });
    await bench.do("R U R' U' R' F R2");
    expect(bench.drill.way?.done).toBe(8);
    await bench.do('B');
    expect([bench.drill.wrong, bench.drill.way?.done]).toEqual([true, 8]);
    await bench.do("B'");
    expect([bench.drill.wrong, bench.drill.way?.done]).toEqual([false, 8]);
    await bench.followHints();
    expect(bench.drill.way).toBeNull();
  });

  it('counts seeing and turning while they happen, and keeps both when it’s done', async () => {
    const bench = await ready('pll:T', 'test');
    await bench.wait(700);
    expect(bench.drill.spent).toEqual({ seeing: 700, turning: 0 });
    // Trying the top is still looking.
    await bench.do("U U'", 100);
    await bench.wait(300);
    expect(bench.drill.spent).toEqual({ seeing: 1_200, turning: 0 });
    await bench.do('R', 100);
    await bench.wait(400);
    expect(bench.drill.spent).toEqual({ seeing: 1_300, turning: 400 });
    // A test shows nothing, but knows where they are and the rest.
    expect([bench.drill.hint, bench.drill.way]).toMatchObject([[], { alg: 0, done: 1 }]);
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.ahead))).toBe("U R' U' R' F R2 U' R' U' R U R' F'");
    await bench.turn(bench.drill.ahead);
    const { seeMs, turnMs } = bench.saved[0];
    expect(bench.drill.spent).toEqual({ seeing: seeMs, turning: turnMs });
    expect(seeMs).toBe(1_300);
  });

  it('leaves time to recall a case before it helps, again after they went on alone', async () => {
    const bench = await ready('pll:T', 'help');
    await bench.wait(4_800);
    expect(bench.drill.hint).toEqual([]);
    await bench.do('R');
    await bench.wait(4_900);
    expect(bench.drill.hint).toEqual([]);
    await bench.wait(200);
    expect(bench.drill.hint[0]).toEqual({ face: 'D', quarters: 1 });
    await bench.do('U');
    expect(bench.drill.hint).not.toEqual([]);
    bench.drill.hide();
    expect(bench.drill.hint).toEqual([]);
    await bench.do("R'");
    await bench.wait(5_100);
    await bench.do("U' R'");
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))).toBe("F R2 U' R' U' R U R' F'");
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true });
  });

  it('stays silent in a test until 10 seconds without a turn', async () => {
    const bench = await ready('pll:T');
    await bench.wait(9_900);
    expect(bench.drill.hint).toEqual([]);
    await bench.wait(200);
    expect(bench.drill.hint.length).toBeGreaterThan(0);
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true });
  });

  it('doesn’t hold it against anyone that the cube was put down', async () => {
    const bench = await ready('pll:T');
    await bench.wait(90_000);
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, mode: 'learn', firstMs: null, seeMs: null });
  });

  it('says how to take back a wrong turn, and then the go continues', async () => {
    const bench = await ready('pll:T');
    await bench.do("R U R' U' R' F'");
    await bench.wait(1_900);
    expect(bench.drill.showing).toBe('nothing');
    await bench.wait(200);
    expect([bench.drill.showing, bench.drill.wrong, heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))]).toEqual(['back', true, 'F']);
    // Another one on top: both are taken back, the last one first.
    await bench.do('U');
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))).toBe("U' F");
    await bench.do("U' F");
    expect([bench.drill.showing, bench.drill.phase]).toEqual(['nothing', 'turning']);
    await bench.do("F R2 U' R' U' R U R' F'");
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true, slips: 1 });
  });

  it('gives up on a broken case, and leads back by undoing it', async () => {
    const setup = undoing(PLL.T[0]);
    const bench = new Bench(queue(['pll:T', 'test'], ['pll:T', 'help']), SOLVED, alwaysFrom(setup));
    await bench.connect();
    await bench.setUp();
    const start = bench.state;
    await bench.do("R U R' U' R' F' L U R F");
    await bench.wait(5_100);
    expect(bench.saved[0]).toMatchObject({ ok: false, mistake: { kind: 'turn', due: 'F', did: "F'" } });
    expect(bench.drill.remark).toBe('');
    bench.drill.again();
    await settle();
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.guide.todo))).toBe("F' R' U' L' F R U R U' R'");
    await bench.setUp();
    expect(bench.state).toBe(start);
  });

  it('tries the same one again from the same start, then carries on where it was', async () => {
    const bench = new Bench(queue(['pll:T', 'test'], ['pll:Y', 'test']));
    await bench.connect();
    await bench.setUp();
    const start = bench.state;
    await bench.turn(solution(start, PLL.T, solvedButTop));
    await bench.wait(1_600);
    bench.drill.again();
    await bench.setUp();
    expect(bench.state).toBe(start);
    expect(bench.drill.task?.item).toBe('pll:T');
    await bench.turn(solution(start, PLL.T, solvedButTop));
    await bench.setUp();
    expect(bench.drill.task?.item).toBe('pll:Y');
    solution(bench.state, PLL.Y, solvedButTop);
  });

  describe('again', () => {
    /** T is done, and Y is the next one. */
    const afterT = async () => {
      const bench = new Bench(queue(['pll:T', 'test'], ['pll:Y', 'test'], ['pll:Ua', 'test']));
      await bench.connect();
      await bench.setUp();
      const start = bench.state;
      await bench.turn(solutionOf('pll:T', start));
      return { bench, start };
    };
    /** Whatever the drill says it's about, that's what's on the cube, and what gets saved. */
    const solveNext = async (bench: Bench) => {
      await bench.setUp();
      const { item } = bench.drill.task!;
      expect(bench.drill.phase).toBe('ready');
      await bench.turn(solutionOf(item, bench.state));
      expect(bench.saved.at(-1)).toMatchObject({ item, ok: true });
      return item;
    };

    it('means the case that was turned at last, not one that was only skipped', async () => {
      const { bench, start } = await afterT();
      await bench.wait(1_600);
      expect(bench.drill.task?.item).toBe('pll:Y');
      bench.drill.skip();
      await settle();
      bench.drill.again();
      await bench.setUp();
      expect(bench.state).toBe(start);
      expect([await solveNext(bench), await solveNext(bench)]).toEqual(['pll:T', 'pll:Ua']);
    });

    it('survives losing the cube on the way to the next one', async () => {
      const { bench, start } = await afterT();
      await bench.wait(1_600);
      const [first] = bench.drill.guide.todo;
      await bench.turn([first]);
      bench.drill.cubeGone();
      bench.drill.again();
      await bench.connect();
      await bench.setUp();
      expect(bench.state).toBe(start);
      expect([await solveNext(bench), await solveNext(bench)]).toEqual(['pll:T', 'pll:Y']);
    });

    it('does the same when it’s tapped twice', async () => {
      const { bench } = await afterT();
      bench.drill.again();
      await settle();
      bench.drill.again();
      await settle();
      expect([await solveNext(bench), await solveNext(bench), await solveNext(bench)]).toEqual(['pll:T', 'pll:Y', 'pll:Ua']);
      await bench.wait(1_600);
      expect(bench.drill.phase).toBe('finished');
    });

    it('works after the last one, too', async () => {
      const bench = new Bench(queue(['pll:T', 'test']));
      await bench.connect();
      expect(await solveNext(bench)).toBe('pll:T');
      await bench.wait(1_600);
      expect(bench.drill.phase).toBe('finished');
      bench.drill.again();
      expect(await solveNext(bench)).toBe('pll:T');
      await bench.wait(1_600);
      expect(bench.drill.phase).toBe('finished');
    });

    it('sets the case up again after the mirror’s algorithm, instead of finishing it first', async () => {
      const bench = await ready('pll:Ua', 'test', undoing(PLL.Ua[0]));
      const start = bench.state;
      await bench.do(PLL.Ub[0]);
      await bench.wait(1_600);
      expect(bench.saved[0].mistake?.kind).toBe('twin');
      bench.drill.again();
      expect(countTurns(await bench.setUp())).toBeLessThanOrEqual(11);
      expect(bench.state).toBe(start);
      expect(bench.drill).toMatchObject({ phase: 'ready', task: { item: 'pll:Ua' } });
    });
  });

  it('ends a new case with one skip, even when it can’t be set up', async () => {
    const bench = new Bench(newCase('pll:Ua', ['pll:T']));
    await bench.connect();
    await bench.setUp();
    bench.drill.skip();
    await settle();
    expect(bench.drill.phase).toBe('finished');

    const broken = new Bench(newCase('pll:Ua', ['pll:T']), SOLVED, { ...lastLayer, setups: () => { throw new Error('No way'); } });
    const log = console.error;
    console.error = () => {};
    await broken.connect();
    console.error = log;
    expect(broken.drill).toMatchObject({ phase: 'preparing', problem: 'Couldn’t set this one up. Try the next one.' });
    broken.drill.skip();
    await settle();
    expect(broken.drill).toMatchObject({ phase: 'finished', task: null });
    expect(broken.saved).toEqual([]);
  });

  it('saves nothing when the cube turns out to be somewhere else, even solved', async () => {
    const bench = await ready('pll:T');
    await bench.do("R U R'");
    await bench.isSolved();
    expect(bench.drill).toMatchObject({ phase: 'setup', task: { item: 'pll:T' } });
    await bench.setUp();
    await bench.do('R U');
    bench.state = applyTurns(bench.state, 'F');
    bench.history += ' F';
    await bench.connect();
    expect(bench.drill).toMatchObject({ phase: 'setup', task: { item: 'pll:T' } });
    expect(bench.saved).toEqual([]);
    await bench.setUp();
    // Hearing what it already knew changes nothing.
    await bench.do('U');
    await bench.connect();
    expect(bench.drill.phase).toBe('turning');
  });

  it('keeps the day a go was made on', async () => {
    const bench = await ready('pll:T');
    await bench.turn(solutionOf('pll:T', bench.state));
    expect(bench.saved[0].day).toBe(Math.floor(Date.UTC(2026, 5, 1) / 864e5));
  });

  it('drops a go when the cube disconnects, and asks for it again', async () => {
    const bench = await ready('pll:T');
    await bench.do("R U R'");
    bench.drill.cubeGone();
    expect(bench.drill.phase).toBe('no-cube');
    expect(bench.drill.wakeAt).toBeNull();
    bench.state = SOLVED;
    await bench.connect();
    expect(bench.saved).toEqual([]);
    await bench.setUp();
    expect(bench.drill).toMatchObject({ phase: 'ready', task: { item: 'pll:T' } });
  });

  it('ends when there’s nothing left', async () => {
    const bench = new Bench(queue(['pll:T', 'test']));
    await bench.connect();
    await bench.setUp();
    await bench.turn(solution(bench.state, PLL.T, solvedButTop));
    await bench.wait(2_000);
    expect(bench.drill.phase).toBe('finished');
    expect(bench.drill.wakeAt).toBeNull();
  });
});

describe('goals other than the last layer', () => {
  const PAIR = "U R U' R'";
  const pairs = algCoach({ algs: () => [PAIR], goal: () => pairsDone });

  it('a pair counts whichever way it’s solved, and nothing is said about how', async () => {
    const setup = formatTurns(algTurns(undoing(PAIR), SOLVING_HOLD));
    for (const [way, slips] of [[PAIR, 0], ["U F' U F R U' R'", 0], ["U R R' R U' R'", 1]] as const) {
      const bench = new Bench(queue(['f2l:1', 'test']), SOLVED, { ...pairs, setups: () => [setup] });
      await bench.connect();
      await bench.setUp();
      expect(pairsDone(bench.state)).toBe(false);
      await bench.do(way);
      expect(pairsDone(bench.state)).toBe(true);
      expect(bench.saved[0]).toMatchObject({ ok: true, helped: false, slips });
      expect(bench.saved[0].own).toBeUndefined();
      expect(bench.saved[0].mistake).toBeUndefined();
      expect(bench.drill.remark).toBe('');
    }
  });

  it('a pair that takes far too many turns isn’t known yet', async () => {
    const setup = formatTurns(algTurns(undoing(PAIR), SOLVING_HOLD));
    const bench = new Bench(queue(['f2l:1', 'test']), SOLVED, { ...pairs, setups: () => [setup] });
    await bench.connect();
    await bench.setUp();
    await bench.do("U2 F' U2 F R U' R' U R U' R'");
    expect(bench.saved[0]).toMatchObject({ ok: true, turns: 11, mistake: { kind: 'long', turns: 4 } });
    expect(isClean(bench.saved[0])).toBe(false);
  });

  it('without turns to show, it waits for the solver', async () => {
    const setup = formatTurns(algTurns(undoing(PAIR), SOLVING_HOLD));
    const bench = new Bench(queue(['look:pairs', 'test']), SOLVED, { ...pairs, solutions: () => [], setups: () => [setup] });
    await bench.connect();
    await bench.setUp();
    await bench.wait(30_000);
    await bench.do('U R', 12_000);
    expect(bench.drill).toMatchObject({ phase: 'turning', hint: [] });
    await bench.do("U' R'");
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: false, slips: 0, pauses: 1 });
  });

  it('shows a way on from where the pair is now, if the coach has one, and not the way back', async () => {
    const setup = formatTurns(algTurns(undoing(PAIR), SOLVING_HOLD));
    const start = applyTurns(SOLVED, setup);
    const WAY_ON = "U2 F R U' R' U R U' R'";
    const coach = { ...pairs, setups: () => [setup], solutions: (_: unknown, state: string) => (state === start ? [PAIR] : [WAY_ON]) };
    const bench = new Bench(queue(['f2l:1', 'test']), SOLVED, coach);
    await bench.connect();
    await bench.setUp();
    await bench.do("U2 F'");
    // They may think for as long as they like.
    await bench.wait(60_000);
    expect(bench.drill.hint).toEqual([]);
    bench.drill.show();
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))).toBe(WAY_ON);
    expect(bench.drill.wrong).toBe(false);
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true });
  });

  const blindCross = async () => {
    const crossDone = (state: string) => [1, 3, 5, 7].every((i) => state[i] === 'U')
      && state[10] === 'R' && state[19] === 'F' && state[37] === 'L' && state[46] === 'B';
    const setup = formatTurns(algTurns("D' R F", SOLVING_HOLD));
    const cross = { ...algCoach({ algs: () => ["F' R' D"], goal: () => crossDone }), setups: () => [setup] };
    const bench = new Bench(queue(['cross:3', 'blind']), SOLVED, cross);
    await bench.connect();
    await bench.setUp();
    expect(crossDone(bench.state)).toBe(false);
    return bench;
  };

  it('a blind cross hides the cube, and says how much was planned', async () => {
    const bench = await blindCross();
    await bench.wait(14_000);
    expect(bench.drill.hidden).toBe(false);
    await bench.do("F' R'", 300);
    expect(bench.drill.hidden).toBe(true);
    await bench.do('D', 1_400);
    expect(bench.drill.hidden).toBe(false);
    expect(bench.saved[0]).toMatchObject({ ok: true, mode: 'blind', firstMs: 14_300, pauses: 1, planned: 2, turns: 3 });
  });
});
