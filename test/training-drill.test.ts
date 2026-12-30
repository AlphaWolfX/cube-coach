import { describe, expect, it } from 'vitest';
import { SOLVED, applyTurns, formatTurns, invertTurns, parseTurns } from '../src/cube/state';
import { SOLVING_HOLD, algTurns, heldText } from '../src/cube/hold';
import { countTurns } from '../src/solve/solve';
import { type Mode, type Task, algCoach, ownWay } from '../src/training';
import { back, begins, join, routeOf, turnsOf } from '../src/training/route';
import { Bench, OLL, PLL, SIDES, TOPS, alwaysFrom, lastLayer, pairsDone, run, settle, solution, solvedButTop, undoing, yellowUp } from './training-bench';

const queue = (...tasks: [string, Mode][]) => {
  const left = tasks.map(([item, mode]) => ({ item, mode }) as Task);
  return () => left.shift() ?? null;
};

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

  it('is ready for the taught side while learning, and any side in a test', async () => {
    const bench = new Bench(queue(['pll:T', 'learn'], ['pll:Jb', 'help'], ...Array(8).fill(['pll:T', 'test'])));
    await bench.connect();
    await bench.setUp();
    expect(solvedButTop(run(bench.state, PLL.T[0]))).toBe(true);
    await bench.followHints();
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
    expect(ownWay([bench.saved[0]])).toBeNull();
    expect(ownWay([bench.saved[0], bench.saved[0]])).toBe(other);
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
    expect(bench.drill.remark).toBe('Right one, wrong angle: matching corners go on your left.');
  });

  it('doesn’t count two algorithms where one would do', async () => {
    const bench = await ready('pll:Jb');
    const twoLooks = TOPS.flatMap((top) => SIDES.flatMap((hold) => ['Ua', 'Ub', 'H', 'Z'].flatMap((second) => {
      const first = [...algTurns(top, SOLVING_HOLD), ...algTurns(PLL.T[0], hold)];
      try {
        return [[...first, ...solution(applyTurns(bench.state, formatTurns(first)), PLL[second], solvedButTop)]];
      } catch { return []; }
    })));
    await bench.turn(twoLooks[0]);
    expect(solvedButTop(bench.state)).toBe(true);
    expect(bench.saved[0]).toMatchObject({ ok: false, mistake: { kind: 'long' } });
    expect(bench.saved[0].own).toBeUndefined();
    expect(bench.drill.remark).toBe('Solved, but one algorithm does it all.');
  });

  it('shows every turn while learning, and the way back after a wrong one', async () => {
    const bench = await ready('pll:T', 'learn');
    const held = () => heldText(SOLVING_HOLD, formatTurns(bench.drill.hint));
    expect(held()).toBe(PLL.T[0]);
    await bench.do("R U R' U' R'");
    expect(held()).toBe("F R2 U' R' U' R U R' F'");
    await bench.do("F'");
    expect(bench.drill.wrong).toBe(true);
    expect(held()).toBe("F2 R2 U' R' U' R U R' F'");
    await bench.do('F F');
    expect(bench.drill.wrong).toBe(false);
    await bench.wait(60_000);
    expect(bench.drill.phase).toBe('turning');
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true, mode: 'learn' });
  });

  it('helps after a pause of 2 seconds, and only then', async () => {
    const bench = await ready('pll:T', 'help');
    await bench.wait(1_800);
    expect(bench.drill.hint).toEqual([]);
    await bench.do('R');
    await bench.wait(2_100);
    expect(bench.drill.hint[0]).toEqual({ face: 'D', quarters: 1 });
    await bench.do('U');
    expect(bench.drill.hint).toEqual([]);
    await bench.do("R'");
    // The second time it's needed, it stays.
    await bench.wait(2_100);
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

  it('gives up on a broken case, and leads back by undoing it', async () => {
    const setup = undoing(PLL.T[0]);
    const bench = new Bench(queue(['pll:T', 'test'], ['pll:T', 'help']), SOLVED, alwaysFrom(setup));
    await bench.connect();
    await bench.setUp();
    const start = bench.state;
    await bench.do("R U R' U' R' F'");
    await bench.wait(5_100);
    expect(bench.saved[0]).toMatchObject({ ok: false, mistake: { kind: 'turn', due: 'F', did: "F'" } });
    expect(bench.drill.remark).toBe('');
    bench.drill.again();
    await settle();
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.guide.todo))).toBe("F R U R U' R'");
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

  it('a pair counts however it’s solved, and nothing is said about how', async () => {
    const setup = formatTurns(algTurns(undoing(PAIR), SOLVING_HOLD));
    for (const [way, slips] of [[PAIR, 0], ["U2 F' U2 F R U' R' U R U' R'", 0], ["U R R' R U' R'", 1]] as const) {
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
    await bench.wait(10_100);
    expect(heldText(SOLVING_HOLD, formatTurns(bench.drill.hint))).toBe(WAY_ON);
    expect(bench.drill.wrong).toBe(false);
    await bench.followHints();
    expect(bench.saved[0]).toMatchObject({ ok: true, helped: true });
  });

  it('a blind cross hides the cube, and says how much was planned', async () => {
    const crossDone = (state: string) => [1, 3, 5, 7].every((i) => state[i] === 'U')
      && state[10] === 'R' && state[19] === 'F' && state[37] === 'L' && state[46] === 'B';
    const setup = formatTurns(algTurns("D' R F", SOLVING_HOLD));
    const cross = { ...algCoach({ algs: () => ["F' R' D"], goal: () => crossDone }), setups: () => [setup] };
    const bench = new Bench(queue(['cross:3', 'blind']), SOLVED, cross);
    await bench.connect();
    await bench.setUp();
    expect(crossDone(bench.state)).toBe(false);
    await bench.wait(14_000);
    expect(bench.drill.hidden).toBe(false);
    await bench.do("F' R'", 300);
    expect(bench.drill.hidden).toBe(true);
    await bench.do('D', 1_400);
    expect(bench.drill.hidden).toBe(false);
    expect(bench.saved[0]).toMatchObject({ ok: true, mode: 'blind', firstMs: 14_300, pauses: 1, planned: 2, turns: 3 });
    expect(bench.drill.remark).toBe('Two of three planned.');
  });
});
