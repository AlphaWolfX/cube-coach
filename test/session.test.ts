import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CubeSession, type CubeMove } from '../src/bluetooth/session';
import { SimulatedCube } from '../src/bluetooth/simulated';
import { SOLVED, applyTurns } from '../src/cube/state';

const events = () => ({
  state: vi.fn(), move: vi.fn<(move: CubeMove) => void>(), gyro: vi.fn(), battery: vi.fn(), info: vi.fn(), closed: vi.fn(),
});
const settle = () => vi.advanceTimersByTimeAsync(50);

async function connect(cube = new SimulatedCube()) {
  const on = events();
  const opening = CubeSession.open(cube, on);
  await settle();
  const session = await opening;
  await settle();
  return { cube, on, session, turns: () => on.move.mock.calls.map(([m]) => m.turn).join(' ') };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a live cube', () => {
  it('reads the state, battery and model when it connects', async () => {
    const cube = new SimulatedCube();
    cube.state = applyTurns(SOLVED, "R U R' F2");
    const { on, session } = await connect(cube);
    expect(session.state).toBe(cube.state);
    expect(on.state).toHaveBeenCalledWith(cube.state, 'connected');
    expect(on.battery).toHaveBeenCalledWith(87);
    expect(on.info).toHaveBeenCalledWith({ model: 'Simulator', firmware: '1.0', hardware: '1.0' });
  });

  it('follows every turn, in both directions', async () => {
    const { cube, session, turns } = await connect();
    const played = "U R F D L B U' R' F' D' L' B'";
    cube.turn(played);
    await settle();
    expect(turns()).toBe(played);
    expect(session.state).toBe(applyTurns(SOLVED, played));
  });

  it('recovers turns lost over Bluetooth, in the right order', async () => {
    const { cube, session, turns, on } = await connect();
    cube.turn('R U');
    cube.dropNext = 3;
    cube.turn("F D' L");
    cube.turn('B U');
    await settle();
    expect(turns()).toBe("R U F D' L B U");
    expect(session.state).toBe(cube.state);
    expect(on.move.mock.calls.filter(([m]) => m.cubeTime === null)).toHaveLength(3);
  });

  it('recovers a lost last turn from the cube’s regular state report', async () => {
    const { cube, session, turns } = await connect();
    cube.turn('R');
    await settle();
    cube.dropNext = 1;
    cube.turn('U');
    await vi.advanceTimersByTimeAsync(1000);
    expect(turns()).toBe('R');
    cube.sendState();
    await settle();
    expect(turns()).toBe('R U');
    expect(session.state).toBe(cube.state);
  });

  it('stays right for hundreds of turns, past the counter’s wrap at 256', async () => {
    const { cube, session, on } = await connect();
    for (let i = 0; i < 150; i++) {
      if (i % 40 === 39) cube.dropNext = 1;
      cube.turn("R U' F");
      await settle();
    }
    cube.turn('D');
    await settle();
    expect(on.move).toHaveBeenCalledTimes(451);
    expect(session.state).toBe(cube.state);
  });

  it('corrects itself only when the cube disagrees twice', async () => {
    const { cube, session, on } = await connect();
    const other = applyTurns(SOLVED, 'R');
    const reply = vi.spyOn(cube, 'write').mockResolvedValue();
    cube.state = other;
    cube.sendState();
    await settle();
    expect(session.state).toBe(SOLVED);
    expect(reply).toHaveBeenCalledTimes(1); // asked the cube to confirm
    cube.sendState();
    await settle();
    expect(session.state).toBe(other);
    expect(on.state).toHaveBeenLastCalledWith(other, 'corrected');
  });

  it('can be told the cube is solved', async () => {
    const { cube, session, on } = await connect();
    cube.turn('R');
    await settle();
    await session.markSolved();
    await settle();
    expect(session.state).toBe(SOLVED);
    expect(cube.state).toBe(SOLVED);
    expect(on.state).toHaveBeenLastCalledWith(SOLVED, 'marked-solved');
  });

  it('passes gyro readings through', async () => {
    const { cube, on } = await connect();
    cube.tilt({ w: 0.5, x: -0.5, y: 0.5, z: -0.5 });
    await settle();
    const [q] = on.gyro.mock.lastCall!;
    expect([q.w, q.x, q.y, q.z].map((v: number) => Math.round(v * 100) / 100)).toEqual([0.5, -0.5, 0.5, -0.5]);
  });

  it('gives up with a clear message when the address is wrong', async () => {
    const on = events();
    const opening = CubeSession.open(new SimulatedCube('AB:12:34:56:78:9A', '11:22:33:44:55:66'), on);
    const failure = expect(opening).rejects.toThrow('couldn’t be read');
    await vi.advanceTimersByTimeAsync(7000);
    await failure;
    expect(on.state).not.toHaveBeenCalled();
    expect(on.closed).not.toHaveBeenCalled();
  });

  it('reports a disconnect once', async () => {
    const { cube, session, on } = await connect();
    await cube.close();
    await session.close();
    expect(on.closed).toHaveBeenCalledTimes(1);
  });
});
