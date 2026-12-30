import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BorrowedPicture } from '../src/app/picture';
import { Player } from '../src/app/player';
import { type Walk, caseWalk, countIn, crossPlan, endOf, turnsIn, written } from '../src/app/walks';
import { SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns } from '../src/cube/state';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A player, what a cube on screen would show by now, and what was said. */
function start(speed = 1) {
  const shown = { state: SOLVED, lit: {} as unknown, begun: '', turns: 0 };
  const picture = {
    show: (state: string) => { Object.assign(shown, { state, begun: '' }); },
    turn: (turn: Parameters<typeof applyTurn>[1]) => { Object.assign(shown, { state: applyTurn(shown.state, turn), begun: '', turns: shown.turns + 1 }); },
    setTurn: (face: string) => { shown.begun = face; },
    setHold: () => {},
    highlight: (lit: unknown) => { shown.lit = lit; },
    lookAt: () => true,
  } as unknown as BorrowedPicture;
  const said: string[] = [];
  const player = new Player((text) => said.push(text), () => speed);
  player.on(picture);
  const pass = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
  const toTheEnd = async () => { while (player.playing.value) await pass(); };
  const until = async (at: number) => { while (player.at.value < at) await pass(20); };
  return { player, shown, said, pass, toTheEnd, until };
}

const T = caseWalk('pll:T');
const after = (walk: Walk, count: number) => turnsIn(walk).slice(0, count).flatMap(({ turns }) => turns).reduce(applyTurn, walk.start);

describe('a case', () => {
  it('waits to be recognised, plays to the end, and comes back a moment later', async () => {
    const { player, shown, said, pass, toTheEnd } = start();
    const [see, why] = T.ideas;
    player.open(T);
    const rest = [T.start, see.lit, see.text, -1];
    const now = () => [shown.state, shown.lit, player.text.value, player.at.value];
    await pass(5_000);
    expect(now()).toEqual(rest);
    player.toggle();
    // They've read that already.
    expect([player.text.value, player.at.value, player.playing.value]).toEqual([why.text, 0, true]);
    await toTheEnd();
    expect(now()).toEqual([SOLVED, why.lit, why.text, 14]);
    await pass(2_000);
    expect(now()).toEqual(rest);
    expect([vi.getTimerCount(), said]).toEqual([0, [why.text]]);
  });

  it('plays one part from the right place, and goes on from there', async () => {
    const { player, shown, pass, toTheEnd } = start();
    player.open(T);
    player.look(4);
    expect(shown.state).toBe(after(T, 4));
    await toTheEnd();
    expect(shown.state).toBe(after(T, 10));
    player.toggle();
    await pass(1_200);
    player.toggle();
    const { state } = shown;
    expect([after(T, 11), after(T, 12)]).toContain(state);
    await pass(10_000);
    // Stopped is stopped, and nothing waits any longer.
    expect([shown.state, player.playing.value, vi.getTimerCount()]).toEqual([state, false, 0]);
    player.toggle();
    await toTheEnd();
    expect(shown.state).toBe(SOLVED);
  });
});

describe('the speed', () => {
  it('is for the turns, and leaves the reading alone', async () => {
    const lasts = async (speed: number) => {
      const { player, pass } = start(speed);
      player.open(T);
      player.toggle();
      let ms = 0;
      while (player.playing.value) { await pass(20); ms += 20; }
      return ms;
    };
    const [half, usual, double] = [await lasts(0.5), await lasts(1), await lasts(2)];
    const turning = half - usual;
    expect(turning).toBeGreaterThan(5_000);
    expect(usual - double).toBeCloseTo(turning / 2, -3);
    expect(usual - turning).toBeGreaterThan(1_000);
  });
});

describe('ways one after another', () => {
  const start0 = applyTurns(SOLVED, "R U F2 L' D R");
  const { walk: better } = crossPlan(start0, SOLVING_HOLD)!;
  const lit = { pieces: ['U'] };
  const yours: Walk = {
    start: start0, hold: SOLVING_HOLD, before: [], ideas: [
      { text: '', turns: written(SOLVING_HOLD, "R U R'"), lit, about: [] },
      { text: 'This moved it away.', turns: [], lit, about: [], instead: { face: 'F', quarters: 1 } },
    ],
  };

  it('goes from their own to the better one by taking turns back, and says each idea once', async () => {
    const { player, shown, said, pass, toTheEnd, until } = start();
    player.play([yours, better]);
    await until(3);
    expect([player.walk.value, shown.state, player.text.value]).toEqual([yours, after(yours, 3), 'This moved it away.']);
    while (!shown.begun) await pass();
    // It's a turn that isn't one of theirs.
    expect([player.at.value, shown.begun]).toEqual([2.5, 'F']);
    const { turns } = shown;
    while (player.walk.value === yours) await pass();
    await pass(1_000);
    expect([shown.state, shown.begun, shown.turns - turns]).toEqual([start0, '', 3]);
    await toTheEnd();
    expect([shown.state, player.at.value]).toEqual([endOf(better).state, countIn(better)]);
    expect(said).toEqual(['This moved it away.', ...better.ideas.map(({ text }) => text).filter(Boolean)]);
    // Once more from the beginning.
    player.toggle();
    expect(player.walk.value).toBe(yours);
  });

  it('forgets what it did on another cube', async () => {
    const { player, shown, until } = start();
    player.play([better]);
    await until(2);
    player.stop();
    const other = start();
    player.on({ ...other, show: (state: string) => { shown.state = state; }, highlight: () => {}, setHold: () => {}, lookAt: () => true } as never);
    player.play([better]);
    expect(shown.state).toBe(start0);
  });
});
