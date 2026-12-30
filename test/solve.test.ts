import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CubeMove } from '../src/bluetooth/session';
import { SOLVED, applyTurn, applyTurns, invertTurns, parseTurns } from '../src/cube/state';
import { pathBetween } from '../src/scramble/generate';
import { turnTimes } from '../src/solve/clock';
import { SolveFlow } from '../src/solve/flow';
import { type Recording, type Solve, countTurns } from '../src/solve/solve';
import { average, best, formatResult, formatTime } from '../src/solve/stats';
import { TiltLog } from '../src/solve/tilt';

const solveOf = (time: number, penalty: Solve['penalty'] = ''): Solve => ({
  id: String(Math.random()), at: '2026-12-30T10:00:00.000Z', time, penalty, scramble: 'R', turns: 1, thinking: 0,
  complete: true, updatedAt: 1, deletedAt: null,
});

describe('times', () => {
  it('trusts the cube’s clock over Bluetooth delays', () => {
    const turns = [0, 400, 900].map((cube, i) => ({ cubeTime: 5_000 + cube, localTime: 100 + cube + [0, 80, 15][i], arrived: 0 }));
    expect(turnTimes(turns)).toEqual([0, 400, 900]);
  });

  it('corrects a cube clock that runs fast', () => {
    const turns = Array.from({ length: 60 }, (_, i) => ({ cubeTime: i * 200 * 1.03, localTime: 50 + i * 200 + (i % 4) * 8, arrived: 0 }));
    expect(Math.abs(turnTimes(turns)[59] - 59 * 200)).toBeLessThan(20);
  });

  it('places recovered turns between their neighbours', () => {
    const lost = { cubeTime: null, localTime: null, arrived: 1_000 };
    const turns = [{ cubeTime: 0, localTime: 0, arrived: 0 }, lost, lost, { cubeTime: 900, localTime: 900, arrived: 900 }, { ...lost, arrived: 1_050 }];
    expect(turnTimes(turns)).toEqual([0, 300, 600, 900, 1_050]);
  });

  it('falls back to this device’s clock if the cube’s jumps back', () => {
    const turns = [[900, 10], [20, 510], [300, 800]].map(([cubeTime, localTime]) => ({ cubeTime, localTime, arrived: localTime }));
    expect(turnTimes(turns)).toEqual([0, 500, 790]);
  });
});

describe('averages', () => {
  it('drops the best and worst, and allows one DNF', () => {
    const solves = [10_000, 12_000, 11_000, 13_000].map((time) => solveOf(time));
    expect(average(solves, 5)).toBeNull();
    expect(average([solveOf(1, 'DNF'), ...solves], 5)).toBe(12_000);
    expect(average([solveOf(1, 'DNF'), solveOf(1, 'DNF'), ...solves], 5)).toBe(Infinity);
  });

  it('counts +2 and shows times as in competitions', () => {
    expect(best([solveOf(9_500, '+2'), solveOf(11_000)])).toBe(11_000);
    expect([12_349, 62_340, 0, Infinity, null].map(formatTime)).toEqual(['12.34', '1:02.34', '0.00', 'DNF', '–']);
    expect(formatResult(solveOf(9_500, '+2'))).toBe('11.50+');
    expect(formatResult(solveOf(9_500, 'DNF'))).toBe('DNF (9.50)');
  });

  it('counts half turns once and ignores turns that cancel', () => {
    expect(countTurns("R R U U' F' F' F' D2")).toBe(3);
    expect(countTurns('')).toBe(0);
  });
});

it('keeps only tilt readings that say something', () => {
  const log = new TiltLog();
  const level = { x: 0, y: 0, z: 0, w: 1 };
  for (let t = 0; t <= 900; t += 20) log.add(t, level);
  log.add(920, { x: 0, y: Math.sin(0.2), z: 0, w: Math.cos(0.2) });
  expect(log.pack(100)).toEqual([-100, 0, 0, 0, 1000, 820, 0, 199, 0, 980]);
});

describe('a solve', () => {
  const SCRAMBLE = "R U2 F' L D2 B'";
  let state = SOLVED;
  let inspection = false;
  let saved: { solve: Solve; recording: Recording }[] = [];
  let flow: SolveFlow;

  const settle = () => vi.advanceTimersByTimeAsync(1);
  async function turn(text: string, gap = 100) {
    for (const quarter of parseTurns(text).flatMap((t) => (t.quarters === 2 ? [{ ...t, quarters: 1 as const }, { ...t, quarters: 1 as const }] : [t]))) {
      await vi.advanceTimersByTimeAsync(gap);
      state = applyTurn(state, quarter);
      const now = performance.now();
      const move: CubeMove = { turn: quarter.face + (quarter.quarters === 3 ? "'" : ''), state, localTime: now, cubeTime: now };
      flow.cubeTurn(move);
    }
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    [state, inspection, saved] = [SOLVED, false, []];
    flow = new SolveFlow({
      scrambler: { scramble: async () => SCRAMBLE, path: async (from, to) => pathBetween(from, to) },
      save: (solve, recording) => saved.push({ solve, recording }),
      changed: () => {}, inspection: () => inspection,
    });
    flow.cubeState(state, 'GAN');
    await settle();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('starts on the first turn, stops when solved and can be replayed', async () => {
    expect(flow.phase).toBe('scrambling');
    await turn(SCRAMBLE);
    expect(flow.phase).toBe('ready');
    await vi.advanceTimersByTimeAsync(4_000);
    flow.cubeTilt({ x: 0, y: 0, z: 0, w: 1 });
    await turn(invertTurns(SCRAMBLE), 250);
    const [{ solve, recording }] = saved;
    expect(saved).toHaveLength(1);
    expect(solve).toMatchObject({ time: 7 * 250, penalty: '', scramble: SCRAMBLE, turns: 6, thinking: 4_250, complete: true });
    expect(applyTurns(recording.start, recording.turns)).toBe(SOLVED);
    expect(recording.times).toHaveLength(8);
    expect(recording.tilt).toEqual([-250, 0, 0, 0, 1000]);
    await settle();
    expect(flow.phase).toBe('scrambling');
  });

  it('doesn’t count a slip of the hand as a start', async () => {
    await turn(SCRAMBLE);
    await turn("U U'");
    expect(flow.phase).toBe('ready');
    await turn('U R');
    expect(flow.phase).toBe('solving');
  });

  it('finds a new way after many wrong turns', async () => {
    await turn("F L U B D' R F U");
    await settle();
    expect(flow.phase).toBe('scrambling');
    expect(flow.guide.wrong).toBeLessThan(6);
    await turn(flow.guide.todo.map(({ face, quarters }) => face + ['', '2', "'"][quarters - 1]).join(' '));
    expect(flow.phase).toBe('ready');
    expect(state).toBe(applyTurns(SOLVED, SCRAMBLE));
  }, 30_000);

  it('keeps a stopped or cut-off solve as a DNF', async () => {
    await turn(SCRAMBLE);
    await turn('U R');
    flow.stop();
    expect(saved[0].solve).toMatchObject({ penalty: 'DNF', turns: 2, complete: true });
    await settle();
    await turn(flow.guide.todo.map(({ face, quarters }) => face + ['', '2', "'"][quarters - 1]).join(' '));
    await turn('U');
    flow.cubeGone();
    expect(saved).toHaveLength(2);
    expect(flow.phase).toBe('no-cube');
  }, 30_000);

  it('applies inspection penalties only when inspection is on', async () => {
    inspection = true;
    await turn(SCRAMBLE);
    await vi.advanceTimersByTimeAsync(15_500);
    expect(flow.inspectionLeft).toBeLessThan(0);
    await turn(invertTurns(SCRAMBLE));
    expect(saved[0].solve.penalty).toBe('+2');
  });

  it('marks a solve that can’t be replayed', async () => {
    await turn(SCRAMBLE);
    await turn('U');
    flow.cubeState(SOLVED, 'GAN');
    expect(saved[0].solve).toMatchObject({ penalty: '', complete: false });
  });
});
