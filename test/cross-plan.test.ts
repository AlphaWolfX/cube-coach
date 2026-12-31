import { type Signal, signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answers } from '../src/app/answers';
import type { AskCoach } from '../src/app/answers';
import type { Helper } from '../src/app/settings';
import { Stuck } from '../src/app/stuck';
import { crossOrder, nextUp } from '../src/app/walks';
import { planCross } from '../src/cross';
import { type Hold, SOLVING_HOLD } from '../src/cube/hold';
import { SOLVED, applyTurn, applyTurns, formatTurns, parseTurns, placeAfter, placeOf } from '../src/cube/state';
import { crossDone } from '../src/f2l';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const ask = (async (name: keyof typeof answers, ...args: never[]) => (answers[name] as (...args: never[]) => unknown)(...args)) as AskCoach;
const EVERY: Helper = { on: true, when: 'every' };

/** Someone with a cube, and the app beside it. */
function someone(helper: Helper | Signal<Helper>, voice = true) {
  const said: string[] = [];
  const held = signal<Hold | null>(SOLVING_HOLD);
  const stuck = new Stuck({
    ask,
    cues: {
      talk: (words) => {
        const now = typeof words === 'string' ? words : words();
        if (now && voice) said.push(now);
      },
      finish: () => {},
      isTalking: false,
      listen: () => {},
    },
    link: { hold: held, asked: signal(SOLVING_HOLD) },
    helper: 'peek' in helper ? helper : signal<Helper>(helper),
    training: () => null,
  });
  const cube = { state: SOLVED };
  const turn = (turns: string) => {
    for (const one of parseTurns(turns)) {
      cube.state = applyTurn(cube.state, one);
      stuck.turn(one, cube.state);
    }
  };
  const scramble = async (turns: string) => {
    cube.state = applyTurns(SOLVED, turns);
    stuck.ready(cube.state);
    await vi.advanceTimersByTimeAsync(10);
  };
  return { stuck, said, cube, held, turn, scramble, wait: (ms: number) => vi.advanceTimersByTimeAsync(ms) };
}

/** Red comes out and round first, and yet orange and green go in before it. */
const THREE = "R U2 F' L2 D B2 R' F2 U L' B D2 R2 F U' L2 B' R D F2";
/** Green stays, and the others go in around it. */
const AROUND = "F2 D' L U2 B R2 D L' F U' R2 B2 L D2 F' R U B' L2 D";
const SCRAMBLES = [THREE, AROUND, "L' B2 U R F' D2 L2 U' B R' D F2 U2 L B' D R2 F L' U", "U F2 R' D B L2 U' R F' D2 B2 L U R2 D' F B' L' U2 R", "B U' L2 F R D' B2 U L' F2 R2 D B' U2 F L D2 R' B U"];

describe('the cross as a whole', () => {
  it('has the edges in the order they go in, after those that are in, with a sentence and a place for each', () => {
    for (const scramble of SCRAMBLES) {
      const state = applyTurns(SOLVED, scramble);
      const { route } = planCross(state, SOLVING_HOLD);
      const plan = crossOrder(state, SOLVING_HOLD)!;
      const [isIn, toGo] = [plan.edges.filter((edge) => edge.isIn), plan.edges.filter((edge) => !edge.isIn)];
      expect([plan.turns, toGo.map(({ edge }) => edge), plan.edges.length, plan.edges.slice(0, isIn.length)]).toEqual([route.turns.length, route.order, 4, isIn]);
      expect(plan.title).toBe(`Cross in ${route.turns.length} turns`);
      const end = applyTurns(state, formatTurns(route.turns));
      expect(crossDone(end)).toBe(true);
      // Its place is where it lies in the end, before white takes the cross round to the centers.
      const white = route.turns.filter(({ face }) => face === 'U');
      for (const { edge, text, lit, colour } of plan.edges) {
        expect(text).toMatch(/^[A-Z].*\.$/);
        // The cross trainer's look: all black but the cross.
        expect([...lit.pieces!].sort()).toEqual(['B', 'F', 'L', 'R', 'U', 'UB', 'UF', 'UL', 'UR']);
        expect(plan.spoken.toLowerCase()).toContain(colour);
        const [goal] = lit.goals ?? [];
        if (!route.order.includes(edge)) {
          // It lies there already.
          expect(goal).toBeUndefined();
          continue;
        }
        expect(goal.piece).toBe(`U${edge}`);
        // Turning white as the way does takes that place to the edge's center.
        expect(white.reduce(placeAfter, goal.place)).toBe(`U${edge}`);
        // And that's where the way puts it: in its gap, wherever white has got to by then.
        const dropped = route.jobs.findIndex(({ places }) => places === edge);
        const then = route.turns.slice(0, dropped + 1);
        expect(placeOf(then.reduce(applyTurn, state), `U${edge}`)).toBe(then.filter(({ face }) => face === 'U').reduce(placeAfter, goal.place));
      }
    }
  });

  it('says it in one breath, and says which go in together or set each other up', () => {
    const three = crossOrder(applyTurns(SOLVED, THREE), SOLVING_HOLD)!;
    expect(three.spoken).toBe('Cross in 6 turns. Blue is in. Orange goes in first, then green, red.');
    expect(three.edges.map(({ colour, text }) => [colour, text])).toEqual([
      ['blue', 'Blue is in.'],
      ['orange', 'Turn yellow: green and orange can both drop in then.'],
      ['green', 'Turn yellow: green and orange can both drop in then.'],
      ['red', 'Red is flipped: its white faces sideways. Bring it out first.'],
    ]);
    const around = crossOrder(applyTurns(SOLVED, AROUND), SOLVING_HOLD)!;
    expect(around.spoken).toBe('Cross in 5 turns. Green is in. Blue goes in first, then red, orange.');
    expect(around.edges.map(({ text }) => text)).toEqual([
      'Place the others around green. Match the centers later.',
      'The blue edge drops in across from green.',
      'Bring the red edge to its gap.',
      'The orange edge drops in next to blue.',
    ]);
  });

  it('is nothing to plan when it is done or a turn away', () => {
    expect(crossOrder(SOLVED, SOLVING_HOLD)).toBeNull();
    expect(crossOrder(applyTurns(SOLVED, 'R'), SOLVING_HOLD)).toBeNull();
    expect(crossOrder(applyTurns(SOLVED, 'U2'), SOLVING_HOLD)).toBeNull();
    expect(nextUp(applyTurns(SOLVED, 'R'), SOLVING_HOLD, false)!.order).toBeUndefined();
    expect(crossOrder(applyTurns(SOLVED, 'R F'), SOLVING_HOLD)!.turns).toBe(2);
  });
});

describe('the coach before the first turn', () => {
  it('on every step shows the whole cross, says it once before the first idea, and marks whichever edge is tapped without a turn', async () => {
    const { stuck, said, scramble, cube } = someone(EVERY);
    await scramble(THREE);
    const plan = crossOrder(cube.state, SOLVING_HOLD)!;
    expect(stuck.plan.value).toEqual(plan);
    // The first one to go in is chosen, and the cube shows its place and no turn.
    expect([stuck.planAt.value, stuck.lit.value, stuck.onCube().turn]).toEqual([1, plan.edges[1].lit, undefined]);
    expect(said).toEqual([`${plan.spoken} Red is flipped: its white faces sideways. Bring it out first.`]);
    const before = cube.state;
    stuck.lookAt(3);
    expect([stuck.planAt.value, stuck.lit.value, cube.state, said.length]).toEqual([3, plan.edges[3].lit, before, 1]);
    stuck.lookAt(0);
    expect([stuck.planAt.value, stuck.lit.value?.goals]).toEqual([0, undefined]);
    // It's said again if the voice comes back, and never twice otherwise.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(said.filter((line) => line.includes('Cross in'))).toHaveLength(1);
    stuck.sayAgain();
    expect(said.filter((line) => line.includes('Cross in'))).toHaveLength(2);
  });

  it('gives way to an idea per turn with the first turn, whichever that is', async () => {
    for (const first of ['', "D'", 'F']) {
      const { stuck, said, scramble, cube, turn, wait } = someone(EVERY);
      await scramble(AROUND);
      expect(stuck.plan.value?.turns).toBe(5);
      const [due] = planCross(cube.state, SOLVING_HOLD).route.turns;
      turn(first || formatTurns([due]));
      expect(stuck.plan.value).toBeNull();
      await wait(10);
      expect([stuck.plan.value, stuck.helping.value, stuck.next.value !== undefined, stuck.hint.value !== '']).toEqual([null, true, true, true]);
      expect(stuck.onCube().turn).toBe(stuck.next.value);
      expect(said.filter((line) => line.includes('Cross in'))).toHaveLength(1);
      stuck.lookAt(2);
      expect(stuck.planAt.value).toBe(1);
    }
  });

  it('has no plan when the cross is a turn away, and goes on as ever', async () => {
    const { stuck, said, scramble } = someone(EVERY);
    await scramble('R');
    expect([stuck.plan.value, stuck.helping.value, stuck.next.value?.text]).toEqual([null, true, "R'"]);
    expect(said.join()).not.toContain('Cross in');
  });

  it('shows nothing of it without the coach, on what’s next, when stuck, or to someone who asks for help', async () => {
    for (const helper of [{ on: false, when: 'every' }, { on: true, when: 'next' }, { on: true, when: 'stuck' }] as Helper[]) {
      const { stuck, said, scramble, wait } = someone(helper);
      await scramble(THREE);
      expect(stuck.plan.value).toBeNull();
      stuck.help(true);
      await wait(10);
      expect([stuck.plan.value, stuck.helping.value, stuck.onCube().turn !== undefined]).toEqual([null, true, true]);
      await wait(60_000);
      expect(said.join()).not.toContain('Cross in');
    }
  });

  it('comes with the coach if that’s turned on before the first turn, goes with it, and doesn’t come back after a turn', async () => {
    const helper = signal<Helper>({ on: false, when: 'every' });
    const { stuck, scramble, turn, wait, cube } = someone(helper);
    await scramble(THREE);
    expect(stuck.plan.value).toBeNull();
    helper.value = EVERY;
    await wait(10);
    expect(stuck.plan.value?.spoken).toBe(crossOrder(cube.state, SOLVING_HOLD)!.spoken);
    helper.value = { on: true, when: 'stuck' };
    expect([stuck.plan.value, stuck.lit.value]).toEqual([null, null]);
    helper.value = { on: false, when: 'every' };
    turn('B');
    helper.value = EVERY;
    await wait(10);
    expect([stuck.plan.value, stuck.helping.value]).toEqual([null, true]);
    // The next solve has one again.
    stuck.over();
    await scramble(AROUND);
    expect(stuck.plan.value?.turns).toBe(5);
  });
});
