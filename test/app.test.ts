import { computed, signal } from '@preact/signals';
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CubeMove } from '../src/bluetooth/session';
import { SimulatedCube } from '../src/bluetooth/simulated';
import { CubeError } from '../src/bluetooth/transport';
import { explain } from '../src/bluetooth/trouble';
import { OnlineBackup } from '../src/app/backup';
import { Library } from '../src/app/library';
import { type CubeListener, CubeLink } from '../src/app/link';
import { type CubePicture, type DrawnCube, Picture } from '../src/app/picture';
import { Simulator, pretendSolve, repeatable } from '../src/app/pretend';
import { Progress } from '../src/app/progress';
import { Reviews } from '../src/app/reviews';
import { Settings } from '../src/app/settings';
import { Solving } from '../src/app/solving';
import { Stuck } from '../src/app/stuck';
import { stepsOf } from '../src/app/steps';
import { endOf, holdAt } from '../src/app/walk';
import { CUE_SETTINGS, Cues } from '../src/cues';
import { LiveSteps } from '../src/review';
import { SOLVING_HOLD, algTurns, readAlg } from '../src/cube/hold';
import { NORMALS, SOLVED, applyTurns, formatTurns, isSolved, parseTurn } from '../src/cube/state';
import { Motion, turnedPose } from '../src/view3d/motion';
import { DEGREE, angleBetween, multiply } from '../src/view3d/quat';
import { CASES } from '../src/lastlayer';
import { pathBetween } from '../src/scramble/generate';
import { fromText, toText } from '../src/storage/format';
import { Spare } from '../src/storage/spare';
import { Store } from '../src/storage/store';
import { ask } from './ask';
import { github } from './github';

// The scrambles need tables that take a moment to work out, once.
beforeAll(() => { pathBetween(SOLVED, applyTurns(SOLVED, 'R')); }, 60_000);

let stores = 0;
const newStore = () => new Store(`app-test-${++stores}`, ['github']);
const until = (check: () => boolean) => vi.waitFor(() => { if (!check()) throw new Error('Not yet'); }, { timeout: 20_000, interval: 5 });

/** Where a page keeps short texts, and the spare copies of solves in it. */
function spareRoom(store: Store) {
  const shelf = new Map<string, string>();
  const spare = new Spare(store.name, {
    get length() { return shelf.size; }, key: (i) => [...shelf.keys()][i] ?? null, getItem: (key) => shelf.get(key) ?? null,
    setItem: (key, value) => { shelf.set(key, value); }, removeItem: (key) => { shelf.delete(key); },
  });
  return { shelf, spare };
}

const picture = (parts: Partial<CubePicture> = {}): CubePicture => ({
  show: () => {}, turn: () => {}, setTurn: () => {}, hold: () => {}, setHold: () => {}, next: () => {}, highlight: () => {}, lookAt: () => true, peek: async () => {}, ...parts,
});

/** The whole app without a screen: a pretend cube, real storage, real scrambles. */
function setUp() {
  const store = newStore();
  const saved = vi.fn();
  const library = new Library(store, saved);
  const settings = new Settings(store);
  const cube = new SimulatedCube();
  const shown: string[] = [];
  const view: DrawnCube = picture({ show: (state) => { shown.push(state); } });
  const onScreen = new Picture(() => view, 1);
  const cues = new Cues();
  const link = new CubeLink({ open: async () => cube, picture: onScreen.live, patience: 1_500, gone: () => cues.hush() });
  const progress = new Progress(library, store, ask);
  const reviews = new Reviews({ ask, library, store, tiltStart: () => link.tiltStart });
  const simulator: Simulator = new Simulator(cube, {
    connect: () => link.connect(),
    isConnected: () => link.status.peek() === 'on',
    isSolving: () => solving.phase.peek() === 'solving',
    turnsLeft: () => (['scrambling', 'ready'].includes(solving.phase.peek()) ? solving.turns.peek().map(({ text }) => text) : null),
    turnShown: () => onScreen.live.coming,
    turnsKnown: () => [],
    heldAs: () => (link.hold.peek() && link.grip.peek()) ?? link.asked.peek(),
    sureOfHold: () => { if (!link.hold.peek()) link.recentre(link.asked.peek()); },
    holdWanted: () => { const shown = stuck.shown.peek(); return shown && { now: holdAt(shown.walk, shown.done), then: endOf(shown.walk).hold }; },
    nextPart: async () => {},
    add: async (entries) => { await store.merge(entries); await library.reload(); },
  }, repeatable(5));
  const scrambler = simulator.scrambler({ scramble: async () => 'R', path: async (from, to) => pathBetween(from, to) });
  const isCoached = signal(false);
  const stuck = new Stuck({ ask, cues, link, training: () => null, helper: computed(() => ({ on: isCoached.value, when: settings.coaching.value })) });
  const solving: Solving = new Solving({ scrambler, library, settings, progress, reviews, cues, stuck, isCoached, asAsked: (face) => link.turnedAsAsked(face) });
  return { store, saved, library, settings, cube, picture: onScreen, view, shown, link, simulator, solving, stuck, progress, reviews, cues };
}

describe('the buttons of the pretend cube', () => {
  it('connect, scramble and solve by themselves', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    const pressed = simulator.press('Solve', () => simulator.whole(0.3));
    expect(simulator.doing.value).toBe('Solve');
    await pressed;
    await until(() => solving.screen.value === 'finished');
    expect(solving.finished.value!.penalty).toBe('');
    expect(simulator.doing.value).toBe('');
  });

  it('turn the cube as it’s drawn, with wide turns, slices and the whole cube', async () => {
    const { link, cube, simulator } = setUp();
    link.follow(new Proxy({}, { get: () => () => {} }) as unknown as CubeListener);
    await link.connect();
    await simulator.turnAsHeld('R');
    // Yellow is up and green in front, so that's orange.
    expect(cube.state).toBe(applyTurns(SOLVED, 'L'));
    cube.turn("L'");
    await until(() => link.state.value === SOLVED && link.grip.peek() !== null);
    link.recentre(SOLVING_HOLD);
    for (const { algs: [{ text }], id } of CASES) {
      // However the one before it ended.
      const [before, hold] = [cube.state, link.grip.peek()!];
      for (const step of readAlg(text, hold)) {
        await simulator.turnAsHeld(step.text);
        await until(() => link.state.value === cube.state && link.grip.peek()?.up === step.hold.up && link.grip.peek()?.front === step.hold.front);
      }
      expect(cube.state, id).toBe(applyTurns(before, formatTurns(algTurns(text, hold))));
    }
  });

  it('turn the middle layer and two layers as hands do, and the picture keeps still what the hand keeps still', async () => {
    const { link, cube, simulator } = setUp();
    const motion = new Motion();
    const heard: { at: number; what: string }[] = [];
    link.follow({
      cubeState: (state) => motion.show(state),
      cubeTurn: (move) => { heard.push({ at: performance.now(), what: move.turn }); motion.turn(parseTurn(move.turn), performance.now()); },
      cubeTilt: (q) => { heard.push({ at: performance.now(), what: 'gyro' }); motion.follow(q, performance.now()); },
      cubeGone: () => {},
    });
    await link.connect();
    await until(() => link.state.value === SOLVED && link.grip.peek() !== null);
    link.recentre(SOLVING_HOLD);
    const where = () => {
      const now = performance.now();
      motion.advance(now);
      const turning = motion.turning(now);
      return motion.pieces.map((pose) => ({ at: pose.at, q: multiply(motion.orientation, turnedPose(pose, turning).turned) }));
    };
    for (const text of ['M', "M2", 'f', "r'", 'S', 'u2']) {
      const [step] = readAlg(text, link.grip.peek()!);
      const axis = NORMALS[step.turns[0].face].findIndex(Boolean);
      // Both sides stay for the middle; with two layers, the side the cube reports.
      const stays = step.middle ? [-1, 1] : [NORMALS[step.turns[0].face][axis]];
      motion.expect(step.middle ? { ...step.middle, quarters: step.turns[0].quarters === 2 ? 2 : step.middle.quarters, middle: true } : { ...step.wide!, wide: true });
      await new Promise((done) => setTimeout(done, 500));
      const first = where();
      heard.length = 0;
      let off = 0;
      let middle = 0;
      const watch = setInterval(() => where().forEach(({ at, q }, i) => {
        const turned = angleBetween(first[i].q, q) / DEGREE;
        // A center looks the same turned about itself, and the picture doesn't keep track of that.
        if (at.filter(Boolean).length < 2) return;
        if (stays.some((end) => Math.abs(at[axis] - end) < 0.5)) off = Math.max(off, turned);
        else if (!at[axis]) middle = Math.max(middle, turned);
      }), 8);
      const began = performance.now();
      await simulator.turnLikeHands(text, 160);
      await until(() => link.state.value === cube.state && link.grip.peek()?.up === step.hold.up && link.grip.peek()?.front === step.hold.front);
      await new Promise((done) => setTimeout(done, 700));
      clearInterval(watch);
      const turns = heard.filter(({ what }) => what !== 'gyro');
      const two = text.includes('2') ? 2 : 1;
      expect(turns.length, text).toBe(step.turns.length * two);
      // The gyro goes first and bit by bit, and the sides come one after the other.
      expect(heard[0].what, text).toBe('gyro');
      expect(heard.filter(({ what, at }) => what === 'gyro' && at < turns[0].at).length, text).toBeGreaterThan(2);
      expect(turns[0].at - began, text).toBeGreaterThan(60);
      // How far apart depends on how busy the machine that runs this is, so only their order is asked for.
      if (step.middle) expect(turns[1].at - turns[0].at, text).toBeGreaterThan(0);
      expect(off, `${text}: its sides moved`).toBeLessThan(6);
      expect(Math.round(middle / 10), `${text}: the middle turned`).toBe(9 * two);
      expect(motion.state, text).toBe(cube.state);
      expect(motion.busy, text).toBe(false);
    }
  }, 20_000);

  it('stop what another one began, and themselves', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    void simulator.press('Solve', () => simulator.whole(30));
    await until(() => solving.phase.value === 'solving');
    const turned = () => link.turns.value.length;
    await simulator.press('Clumsy solve', () => simulator.whole(0.3, 'clumsily'));
    await until(() => solving.screen.value === 'finished');
    const slow = simulator.press('Scramble', () => simulator.scramble(300));
    await until(() => solving.phase.value === 'scrambling' && turned() > 0);
    await simulator.press('Scramble', () => { throw new Error('It should only stop'); });
    await slow;
    const before = turned();
    await new Promise((done) => setTimeout(done, 700));
    expect(turned()).toBe(before);
    expect(simulator.doing.value).toBe('');
  });
});

describe('pretend solves', () => {
  it('really solve the cube, one CFOP step after another', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { start, turns } = pretendSolve(50, repeatable(seed), seed % 3 === 0);
      expect(isSolved(applyTurns(start, turns.map(({ turn }) => turn).join(' ')))).toBe(true);
      const live = new LiveSteps(start);
      for (const { turn, at } of turns) live.turn(parseTurn(turn), at);
      const times = live.steps.map(({ time }) => time!);
      expect(times).toHaveLength(7);
      expect(times.reduce((sum, time) => sum + time)).toBe(50_000);
      if (seed % 3 === 0) expect(times[5]).toBe(0);
    }
  });
});

describe('a solve from start to finish', { timeout: 30_000 }, () => {
  it('remembers where turns were shown, also in a backup', async () => {
    const { link, library, solving, stuck, simulator, store } = setUp();
    link.follow(solving);
    const solve = async (asks: boolean) => {
      const before = library.solves.value.length;
      const done = simulator.press('Solve', () => simulator.whole(1.5));
      if (asks) {
        await until(() => solving.steps.value.steps[5].time !== null);
        stuck.help();
        expect(stuck.shown.value).not.toBeNull();
      }
      await done;
      await until(() => solving.screen.value === 'finished' && library.solves.value.length > before);
      expect(stuck.shown.value).toBeNull();
      return library.solves.value.find(({ id }) => id === solving.finished.value!.id)!;
    };
    const helped = await solve(true);
    expect(helped.helped).toEqual(['pll']);
    expect('helped' in await solve(false)).toBe(false);
    const { entries } = fromText(toText(await store.entries([helped.id])));
    expect(entries).toMatchObject([{ solve: { helped: ['pll'] } }]);
  });

  it('connects, scrambles, solves, saves and starts again', async () => {
    const { link, library, solving, simulator, store, saved, reviews } = setUp();
    const stop = link.follow(solving);
    expect(solving.screen.value).toBe('no-cube');
    await simulator.connect();
    expect(link.status.value).toBe('on');
    expect(link.name.value).toBe('GAN simulator');
    await until(() => link.battery.value === 87 && solving.screen.value === 'scrambling');

    const [first] = solving.turns.value;
    simulator.turn(first.text[0] === 'R' ? 'L' : 'R');
    await until(() => solving.turns.value[0].wrong === true);
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    expect(solving.steps.value.status).toBe('ready');

    const seen: number[] = [];
    const done = solving.steps.subscribe(({ status, steps }) => {
      if (status === 'solving') seen.push(steps.filter(({ time }) => time !== null).length);
    });
    await simulator.solve(0.4);
    await until(() => solving.screen.value === 'finished');
    done();
    // Each step was announced as it was finished, during the solve.
    expect(seen[0]).toBe(0);
    expect(new Set(seen).size).toBeGreaterThan(4);

    const solve = solving.finished.value!;
    await until(() => solving.steps.value.steps.some(({ thinking }) => thinking));
    const { steps, status, elapsed } = solving.steps.value;
    expect(status).toBe('done');
    expect(steps.reduce((sum, { time }) => sum + time!, 0)).toBe(solve.time);
    expect(elapsed()).toBe(solve.time);
    await until(() => saved.mock.calls.length === 1);
    expect((await store.all()).map(({ id }) => id)).toEqual([solve.id]);
    expect(library.current.value).toEqual([solve]);
    expect(stepsOf((await reviews.of(solve))!, steps.map(({ usual }) => usual)).steps).toEqual(steps);

    // Fiddling with the cube leaves the result where it is. What's left of the scramble starts from there.
    await until(() => solving.phase.value === 'scrambling');
    simulator.wrongTurn();
    await until(() => solving.phase.value === 'scrambling' && link.turns.value.length > 0 && !link.solved);
    expect(solving.screen.value).toBe('finished');
    expect(solving.turns.value.some(({ wrong }) => wrong)).toBe(false);
    // The turn that's asked for begins the next one.
    const { length } = solving.turns.value;
    simulator.turn(solving.turns.value[0].text);
    await until(() => solving.screen.value === 'scrambling');
    expect(solving.turns.value.some(({ wrong }) => wrong)).toBe(false);
    expect(solving.turns.value.length).toBeGreaterThanOrEqual(length - 1);
    expect(solving.steps.value.status).toBe('ready');
    stop();
    expect(solving.phase.value).toBe('no-cube');
  });

  it('with the coach, leads through every step and keeps nothing of the solve', async () => {
    const { link, library, solving, simulator, store, stuck } = setUp();
    link.follow(solving);
    await simulator.connect();
    solving.coach(true);
    await simulator.scramble(0);
    await until(() => solving.screen.value === 'ready' && stuck.helping.value && stuck.next.value !== undefined);
    // Nobody asked: it's the coach who shows the way.
    expect([stuck.asked.value, stuck.byIdea.value]).toEqual([false, true]);
    for (let i = 0; i < 200 && !link.solved; i++) {
      await until(() => stuck.next.value !== undefined);
      const after = applyTurns(link.state.value, stuck.next.value!.text);
      simulator.turn(stuck.next.value!.text);
      await until(() => link.state.value === after);
    }
    await until(() => solving.coached.value === 1);
    expect([solving.finished.value, solving.screen.value === 'finished', library.current.value, await store.all()]).toEqual([null, false, [], []]);
    // One that's given up leaves nothing either, and with the clock back it counts again.
    await simulator.scramble(0);
    await until(() => solving.screen.value === 'ready');
    await simulator.solve(0.3, 0.2);
    solving.coach(false);
    expect([solving.isCoached.value, solving.phase.value !== 'solving', stuck.helping.value]).toEqual([false, true, false]);
    await simulator.connect();
    await new Promise((done) => setTimeout(done, 50));
    expect([library.current.value, library.deleted.value, await store.all()]).toEqual([[], [], []]);
  });

  it('lets the coach join in the middle of a solve, which doesn’t count from then on', async () => {
    const { link, library, solving, simulator, store, stuck } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(0);
    await until(() => solving.screen.value === 'ready');
    await simulator.solve(0.3, 0.2);
    expect([solving.phase.value, stuck.helping.value]).toEqual(['solving', false]);
    solving.coach(true);
    expect([solving.phase.value, solving.isCoached.value]).toEqual(['solving', true]);
    // It shows the way from where the cube is.
    for (let i = 0; i < 200 && !link.solved; i++) {
      await until(() => stuck.next.value !== undefined);
      const after = applyTurns(link.state.value, stuck.next.value!.text);
      simulator.turn(stuck.next.value!.text);
      await until(() => link.state.value === after);
    }
    await until(() => solving.coached.value === 1);
    await new Promise((done) => setTimeout(done, 50));
    expect([solving.finished.value, library.current.value, library.deleted.value, await store.all()]).toEqual([null, [], [], []]);
    // Nothing of it was put aside to come back as a solve that was never finished.
    await library.recoverUnfinished();
    expect(library.current.value).toEqual([]);
  });

  it('writes a double turn the same until both halves are done, also one that undoes a mistake', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    await simulator.connect();
    await until(() => solving.turns.value.length > 0);
    const [{ text: due }] = solving.turns.value;
    const wrong = ['U', 'D'].includes(due[0]) ? 'R' : 'U';
    simulator.turn(`${wrong} ${wrong}`);
    await until(() => solving.turns.value[0].text === `${wrong}2`);
    const [{ id }] = solving.turns.value;
    simulator.turn(wrong);
    await until(() => solving.turns.value[0].text !== `${wrong}2`);
    expect(solving.turns.value[0]).toMatchObject({ id, whole: `${wrong}2`, wrong: true });
    simulator.turn(wrong);
    await until(() => !solving.turns.value[0].wrong);
    expect(solving.turns.value[0]).toMatchObject({ text: due });
    expect(solving.turns.value[0].whole).toBeUndefined();
    // The next mistake is another one.
    simulator.turn(wrong);
    await until(() => !!solving.turns.value[0].wrong);
    expect(solving.turns.value[0].whole).toBeUndefined();
  });

  it('has nothing new to say about the scramble for the turns of a solve', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    let told = 0;
    const stop = solving.turns.subscribe(() => { told++; });
    await simulator.solve(0.4, 0.3);
    expect(link.turns.value.length).toBeGreaterThan(5);
    expect(told).toBe(1);
    stop();
  });

  it('keeps a solve as a DNF when the cube stays away, with the steps so far', async () => {
    const { link, solving, simulator, library } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    await simulator.solve(0.4, 0.25);
    await until(() => solving.steps.value.steps[0].time !== null);
    void simulator.dropOut();
    expect(solving.screen.value).toBe('solving');
    expect(library.current.value).toHaveLength(0);
    await until(() => link.status.value === 'off');
    expect(link.problem.value).toContain('disconnected');
    expect(library.current.value[0].penalty).toBe('DNF');
    expect(solving.screen.value).toBe('finished');
    expect(solving.steps.value.status).toBe('stopped');
  });

  it('goes on with a solve when the cube is soon back, and stops if it was solved meanwhile', async () => {
    const { link, solving, simulator, cube, library } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    await simulator.solve(0.4, 0.25);
    await until(() => solving.steps.value.steps[0].time !== null);
    void simulator.dropOut(300);
    expect(link.status.value).toBe('connecting');
    const before = cube.state;
    cube.state = SOLVED;
    await until(() => link.status.value === 'on');
    expect(before).not.toBe(SOLVED);
    const [solve] = library.current.value;
    expect(solve).toMatchObject({ penalty: '', complete: false });
    expect(solve.time).toBeGreaterThan(300);
    expect(link.problem.value).toBe('');
  });

  it('keeps the steps it saw when some turns were lost for good, because nothing can be worked out from the rest', async () => {
    const { link, solving, simulator, library, reviews } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    const solve = simulator.solve(1.5);
    await until(() => solving.steps.value.steps[0].time !== null);
    await simulator.dropOut(150);
    await solve;
    await until(() => solving.screen.value === 'finished');
    const [ended] = library.current.value;
    expect(ended).toMatchObject({ complete: false, penalty: '' });
    await reviews.of(ended);
    await new Promise((done) => setTimeout(done, 50));
    expect(solving.steps.value.status).toBe('done');
    expect(solving.steps.value.steps.every(({ time }) => time !== null)).toBe(true);
  });

  it('brings back a solve that was running when the app was closed, once', async () => {
    const { link, solving, simulator, library, store } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    await simulator.solve(0.3, 0.15);
    await until(() => solving.screen.value === 'solving');
    await until(() => solving.steps.value.steps[0].time !== null);
    const open = async () => {
      const again = new Library(store, () => {});
      await again.reload();
      await again.recoverUnfinished();
      return again.current.value;
    };
    const [found, ...others] = await open();
    expect(others).toEqual([]);
    expect(found).toMatchObject({ penalty: 'DNF', complete: true });
    expect(await open()).toEqual([found]);
    // When it does end, it's the same solve.
    solving.stop();
    await until(() => solving.screen.value === 'finished');
    expect(library.current.value[0].id).toBe(found.id);
  });

  it('keeps a solve that ended just as the app was closed, or while nothing could be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, solving, simulator, link } = setUp();
    const { shelf, spare } = spareRoom(store);
    const library = new Library(store, () => {}, spare);
    Object.assign((solving as unknown as { options: object }).options, { library });
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    // The app is gone before this is done.
    const add = vi.spyOn(store, 'add').mockReturnValue(new Promise(() => {}));
    await simulator.solve(0.3);
    await until(() => solving.screen.value === 'finished');
    const solve = solving.finished.value!;
    expect(solve.penalty).toBe('');
    add.mockRestore();
    const open = async () => {
      const again = new Library(store, () => {}, spare);
      await again.reload();
      await again.recoverUnfinished();
      return again;
    };
    // There's still no room the first time.
    const merge = vi.spyOn(store, 'merge').mockRejectedValue(new Error('full'));
    const full = await open();
    expect([full.current.value, full.unsaved.value]).toEqual([[solve], 1]);
    expect(await full.recording(solve.id)).toMatchObject({ id: solve.id });
    merge.mockRestore();
    await full.setPenalty(solve.id, '+2');
    expect([full.unsaved.value, shelf.size]).toEqual([0, 0]);
    expect((await open()).current.value).toMatchObject([{ id: solve.id, time: solve.time, penalty: '+2' }]);
  });

  it('doesn’t let an old spare copy undo a change', async () => {
    const { store, simulator, library } = setUp();
    const { shelf, spare } = spareRoom(store);
    await simulator.fill(1);
    const [solve] = library.current.value;
    const recording = (await library.recording(solve.id))!;
    await library.setPenalty(solve.id, 'DNF');
    spare.put({ solve, recording });
    shelf.set(`${store.name}:unsaved:broken`, '{"v":1,"sol');
    const again = new Library(store, () => {}, spare);
    await again.reload();
    await again.recoverUnfinished();
    expect(again.current.value).toMatchObject([{ id: solve.id, penalty: 'DNF' }]);
  });

  it('goes back to the scramble when the solve is deleted, and returns to it on undo', async () => {
    const { link, solving, simulator, library } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await simulator.solve(0.2);
    await until(() => solving.screen.value === 'finished' && solving.phase.value === 'scrambling');
    const { id } = solving.finished.value!;
    await library.remove(id);
    expect(solving.screen.value).toBe('scrambling');
    expect(solving.steps.value.status).toBe('ready');
    expect(library.deleted.value.map((solve) => solve.id)).toEqual([id]);
    await library.bringBack(id);
    expect(solving.screen.value).toBe('finished');
  });

  it('can skip a scramble, and give up on a solve', async () => {
    const { link, solving, simulator, library } = setUp();
    link.follow(solving);
    await simulator.connect();
    await until(() => solving.screen.value === 'scrambling');
    const first = solving.scramble.value.turns.join(' ');
    simulator.turn(solving.turns.value[0].text);
    await until(() => solving.scramble.value.done === 1);
    solving.skip();
    await until(() => solving.screen.value === 'scrambling' && solving.scramble.value.done === 0);
    expect(solving.scramble.value.turns.join(' ')).not.toBe(first);
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    // Before there's even a cross, it was only a knock.
    const scramble = solving.scramble.value.turns.join(' ');
    const { id } = simulator.cube.state === SOLVED ? { id: '' } : { id: simulator.cube.state };
    simulator.turn('U');
    await until(() => solving.screen.value === 'solving');
    expect(solving.stop()).toBeNull();
    await until(() => solving.screen.value === 'scrambling');
    expect(library.current.value).toEqual([]);
    expect(applyTurns(simulator.cube.state, solving.turns.value.map(({ text }) => text).join(' '))).toBe(id);
    expect(scramble).not.toBe('');
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    await simulator.solve(0.3, 0.15);
    await until(() => solving.steps.value.steps[0].time !== null);
    const stopped = solving.stop()!;
    expect(solving.screen.value).toBe('finished');
    expect(solving.finished.value).toMatchObject({ id: stopped.id, penalty: 'DNF' });
    // Canceled: it goes on with the next scramble, and is still there for whoever wants it back.
    await library.remove(stopped.id);
    expect([solving.screen.value, library.current.value]).toEqual(['scrambling', []]);
    expect(library.deleted.value).toMatchObject([{ id: stopped.id }]);
    await library.bringBack(stopped.id);
    expect(solving.screen.value).toBe('finished');
    await until(() => library.unsaved.value === 0);
  });

  it('keeps a solve that couldn’t be stored, and stores it later', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { link, solving, simulator, library, store } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    const add = vi.spyOn(store, 'add').mockRejectedValue(new Error('full'));
    await simulator.solve(0.2);
    await until(() => solving.screen.value === 'finished' && library.unsaved.value === 1);
    const { id } = solving.finished.value!;
    expect(await store.all()).toEqual([]);
    // It can be changed all the same.
    await library.setPenalty(id, '+2');
    expect(solving.finished.value!.penalty).toBe('+2');
    add.mockRestore();
    await library.saveUnsaved();
    expect(library.unsaved.value).toBe(0);
    expect(await store.all()).toMatchObject([{ id, penalty: '+2' }]);
    error.mockRestore();
  });

  it('doesn’t claim a solve isn’t saved while it’s only being saved', async () => {
    const { link, solving, simulator, library } = setUp();
    const counts: number[] = [];
    library.unsaved.subscribe((count) => counts.push(count));
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await simulator.solve(0.2);
    await until(() => solving.screen.value === 'finished' && solving.phase.value === 'scrambling');
    await library.setPenalty(solving.finished.value!.id, '+2');
    expect(counts).toEqual([0]);
  });

  it('changes nothing when a change can’t be stored', async () => {
    const { library, store, simulator } = setUp();
    await simulator.fill(3);
    const { id } = library.current.value[0];
    const change = vi.spyOn(store, 'change').mockRejectedValue(new Error('full'));
    await expect(library.remove(id)).rejects.toThrow('full');
    expect(library.current.value).toHaveLength(3);
    change.mockRestore();
    await library.remove(id);
    expect(library.current.value).toHaveLength(2);
  });

  it('counts the inspection down from when the real cube is picked up', async () => {
    const { link, simulator, solving, settings } = setUp();
    settings.inspection.value = true;
    const stop = link.follow(solving);
    await simulator.connect();
    await simulator.scramble(0);
    await until(() => solving.screen.value === 'ready');
    simulator.tilt(10);
    await new Promise((done) => setTimeout(done, 50));
    expect(solving.inspectionLeft()).toBe(15_000);
    simulator.tilt(40);
    await until(() => solving.inspectionLeft()! < 15_000);
    stop();
  });

  it('is held with yellow up and green in front, and put straight that way at any time', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    await simulator.connect();
    const usual = { up: 'D', front: 'F' };
    await until(() => link.grip.value !== null);
    expect([link.asked.value, link.grip.value, link.hold.value]).toEqual([usual, usual, null]);
    simulator.tilt(90);
    await until(() => link.grip.value!.front !== 'F');
    expect(link.straighten()).toEqual(usual);
    expect([link.grip.value, link.hold.value]).toEqual([usual, usual]);
    await simulator.scramble(0);
    await until(() => solving.phase.value === 'ready');
    simulator.turn('R');
    await until(() => solving.phase.value === 'solving');
    simulator.tilt(90);
    await until(() => link.grip.value!.front !== 'F');
    expect(link.straighten()).toEqual(usual);
  });

  it('takes a reset in the middle of a solve for neither a rotation nor picking it up', async () => {
    const { link, simulator, solving, settings, library, cube } = setUp();
    settings.inspection.value = true;
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(0);
    await until(() => solving.phase.value === 'ready');
    const held = { x: 0.5, y: 0.5, z: 0.5, w: 0.5 };
    const still = async () => { cube.tilt(held); await new Promise((done) => setTimeout(done, 45)); };
    await still();
    link.recentre({ up: 'R', front: 'U' });
    await still();
    link.straighten();
    await still();
    expect(solving.inspectionLeft()).toBe(15_000);
    simulator.turn('R');
    await until(() => solving.phase.value === 'solving');
    // It's shown wrong, and put straight.
    link.recentre({ up: 'R', front: 'U' });
    await still();
    link.straighten();
    for (let i = 0; i < 23; i++) await still();
    await link.disconnect();
    await until(() => library.current.value.length === 1);
    const { tilt } = (await library.recording(library.current.value[0].id))!;
    const poses = Array.from({ length: tilt.length / 5 }, (_, i) => tilt.slice(i * 5 + 1, i * 5 + 5).map((v) => Math.abs(v)).join());
    expect(poses.length).toBeGreaterThan(1);
    // With yellow up, in white's terms.
    expect([...new Set(poses)]).toEqual(['0,0,1000,0']);
  });

  it('learns how the cube is held from two right turns, and then names turns to suit', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    await simulator.connect();
    await until(() => solving.screen.value === 'scrambling');
    simulator.tilt(0);
    simulator.tilt(90);
    await until(() => link.grip.value !== null && link.grip.value.front !== 'F');
    // It lay there differently when it connected, so nothing is known yet.
    expect(link.hold.value).toBeNull();
    simulator.wrongTurn();
    await until(() => solving.turns.value[0].wrong === true);
    expect(link.hold.value).toBeNull();
    link.turnedAsAsked('R');
    link.turnedAsAsked('L');
    expect(link.hold.value).toBeNull();
    link.turnedAsAsked('U');
    expect(link.hold.value).toEqual(SOLVING_HOLD);
    expect(link.grip.value).toEqual(SOLVING_HOLD);
    // Once it's known, turning the whole cube is just that, and the names follow a moment later.
    simulator.tilt(90);
    await until(() => link.grip.value!.front !== 'F');
    expect(link.hold.value).toEqual(SOLVING_HOLD);
    await until(() => link.hold.value!.front !== 'F');
    expect(link.hold.value).toEqual(link.grip.value);
    link.turnedAsAsked('R');
    link.turnedAsAsked('U');
    expect(link.hold.value).toEqual(link.grip.value);
  });

  it('learns the solver’s own pace', async () => {
    const { solving, simulator, library, progress } = setUp();
    await simulator.fill(3);
    // Too few to know the steps, so it's a usual solve's pace, as fast as these.
    const mean = library.current.value.reduce((sum, { time }) => sum + time, 0) / 3;
    await until(() => progress.loaded.value);
    expect(progress.usual.value).toBeNull();
    expect(progress.pace.value.reduce((a, b) => a + b)).toBeCloseTo(mean);
    await simulator.fill(20);
    await until(() => progress.usual.value !== null);
    const total = progress.pace.value.reduce((a, b) => a + b);
    const times = library.current.value.map(({ time }) => time);
    expect(total).toBeGreaterThan(Math.min(...times) * 0.9);
    expect(total).toBeLessThan(Math.max(...times));
    expect(solving.steps.value.steps.map(({ usual }) => usual)).toEqual(progress.pace.value);
  });

  it('compares a solve with what was usual before it, once that’s known', async () => {
    const { link, solving, simulator, progress } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await simulator.solve(0.2);
    await until(() => solving.screen.value === 'finished' && solving.phase.value === 'scrambling');
    expect(solving.difference.value).toBeNull();
    await simulator.fill(20);
    const usual = progress.usualTime!;
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    await simulator.solve(0.2);
    await until(() => solving.screen.value === 'finished');
    expect(solving.difference.value!.than).toBe('usual');
    expect(solving.difference.value!.ms).toBeCloseTo(solving.finished.value!.time - usual);
  });

  it('can also be solved clumsily, with something to say about it', async () => {
    const { link, solving, simulator, reviews } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    await simulator.solveClumsily(0.5);
    await until(() => solving.screen.value === 'finished');
    const review = (await reviews.of(solving.finished.value!))!;
    expect(review.finished).toBe(true);
    expect(review.steps.at(-1)!.kind).toBe('pll');
    expect(await reviews.lessons(review, [], {})).toHaveLength(7);
  });

  it('compares another try at the same scramble with the last one, and never calls it a record', async () => {
    const { link, solving, simulator, progress, cues } = setUp();
    const heard = vi.spyOn(cues, 'feel');
    link.follow(solving);
    await simulator.connect();
    await simulator.fill(20);
    await until(() => progress.usual.value !== null && solving.screen.value === 'scrambling');
    const attempt = async (seconds: number) => {
      await simulator.scramble(1);
      await until(() => solving.screen.value === 'ready');
      await simulator.solve(seconds);
      await until(() => solving.screen.value === 'finished' && solving.steps.value.steps.some(({ thinking }) => thinking));
      return solving.finished.value!;
    };
    const first = await attempt(0.5);
    expect(heard).toHaveBeenCalledWith('best');
    const { steps } = solving.steps.value;
    solving.again(first);
    expect(solving.screen.value).not.toBe('finished');
    // The ring shows that try, so that it can be beaten step by step.
    await until(() => solving.steps.value.steps[0].usual === steps[0].time);
    expect(solving.steps.value.steps.map(({ usual }) => usual)).toEqual(steps.map(({ time }) => time));
    heard.mockClear();

    const second = await attempt(0.3);
    expect(second.scramble).toBe(first.scramble);
    expect(solving.difference.value).toEqual({ ms: second.time - first.time, than: 'last try' });
    expect(solving.steps.value.steps.map(({ usual }) => usual)).toEqual(steps.map(({ time }) => time));
    expect(heard).toHaveBeenCalledWith('solved');
    expect(heard.mock.calls.some(([cue]) => cue === 'best')).toBe(false);

    // Then it's back to a new one, against what's usual.
    const third = await attempt(0.3);
    expect(third.scramble).not.toBe(first.scramble);
    expect(solving.difference.value!.than).toBe('usual');
  });
});

describe('looking back', () => {
  const solved = async () => {
    const all = setUp();
    await all.simulator.fill(16);
    return all;
  };

  it('keeps the averages and the steps up to date, whatever changes', async () => {
    const { progress, library } = await solved();
    const seen: number[] = [];
    progress.reviewed.subscribe((list) => seen.push(list.length));
    const counts = () => [progress.averages.solves.length, progress.reviewed.value.length];
    await until(() => progress.loaded.value);
    const steps = progress.reviewed.value.length;
    expect(steps).toBe(library.current.value.filter(({ penalty }) => penalty !== 'DNF').length);
    const { solve } = progress.reviewed.value.at(-1)!;
    await library.remove(solve.id);
    await until(() => progress.reviewed.value.length === steps - 1);
    expect(counts()).toEqual([15, steps - 1]);
    await library.bringBack(solve.id);
    await until(() => progress.reviewed.value.length === steps);
    await library.setPenalty(solve.id, 'DNF');
    await until(() => progress.reviewed.value.length === steps - 1);
    expect(progress.averages.at(1, progress.averages.solves.findIndex(({ id }) => id === solve.id))).toBe(Infinity);
    // It never went blank in between.
    expect(seen.slice(seen.findIndex((count) => count > 0)).every((count) => count >= steps - 1)).toBe(true);
  });

  it('draws the chart again only when something in it changed', async () => {
    const { library, store } = await solved();
    let asked = 0;
    const progress = new Progress(library, store, ((name, ...args) => { asked += Number(name === 'overview'); return ask(name, ...args); }) as typeof ask);
    await until(() => progress.loaded.value);
    await progress.lookBack();
    const { chart, pace } = progress.overview.value!;
    // Slower ones may lie outside, but the goal is always in it.
    expect(chart!.points).toHaveLength(library.current.value.filter(({ penalty }) => penalty !== 'DNF').length);
    expect(chart!.y.from).toBeLessThanOrEqual(progress.goal.time.value);
    expect(pace.kind).toBe('early');
    await progress.lookBack();
    expect(asked).toBe(1);
    await progress.lookBack(5);
    expect(progress.overview.value!.chart!.points.length).toBeLessThanOrEqual(5);
    progress.goal.choose(20_000);
    // It still shows as many solves.
    await progress.lookBack();
    expect(asked).toBe(3);
    expect(progress.overview.value!.chart!.points.length).toBeLessThanOrEqual(5);
    expect(progress.overview.value!.chart!.y.from).toBeLessThanOrEqual(20_000);
  });

  it('works out again what an older version kept about a solve, and leaves the solve as it was', async () => {
    const { simulator, store, library } = setUp();
    await simulator.fill(6);
    const before = await store.everything();
    const [solve] = library.current.value;
    await store.set(`review-${solve.id}`, { version: 3, time: 1, finished: true, takeaway: { text: 'From before' }, findings: null, centre: { up: 'D', front: 'L' } });
    await store.set(`steps-${solve.at.slice(0, 7)}`, { version: 3, steps: Object.fromEntries(library.current.value.map(({ id }) => [id, [[1, 2], null]])) });
    const asked: unknown[][] = [];
    const spy = ((name, ...args) => { asked.push(args); return ask(name, ...args); }) as typeof ask;
    const review = await new Reviews({ ask: spy, library, store, tiltStart: () => 0 }).of(solve);
    expect(review!.steps).not.toEqual([]);
    expect(review!.takeaway?.text).not.toBe('From before');
    // Only the solves before it could tell how the cube was centred, so that's still believed.
    expect(asked.at(-1)![3]).toEqual({ up: 'D', front: 'L' });
    const progress = new Progress(library, store, ask);
    await until(() => progress.loaded.value);
    const { steps } = progress.reviewed.value.at(-1)!;
    expect(steps.cross.turning).toBeGreaterThan(100);
    expect(await store.everything()).toEqual(before);
  });

  it('works a solve out once, and tells it the same way after the app was closed', async () => {
    const { library, store, reviews, link } = await solved();
    const asked: string[] = [];
    const counting = ((name, ...args) => { asked.push(name); return ask(name, ...args); }) as typeof ask;
    const solve = library.current.value[0];
    const first = (await reviews.of(solve))!;
    expect(await reviews.of(solve)).toBe(first);
    const later = new Reviews({ ask: counting, library, store, tiltStart: () => link.tiltStart });
    const again = (await later.of(solve))!;
    // The ones before it needn't be worked out again to compare it with.
    expect(asked).toEqual(['reviewSolve']);
    expect(again).toEqual(first);
    // Without a recording there's nothing to say.
    expect(await reviews.of({ ...solve, id: 'elsewhere' })).toBeNull();
  });
});

describe('the connection', () => {
  it('believes nothing that was said about how the cube is held while it was away', async () => {
    const { link, solving, simulator, cube } = setUp();
    link.follow(solving);
    await simulator.connect();
    link.straighten();
    await until(() => link.hold.value !== null);
    void simulator.dropOut();
    await until(() => link.status.value === 'connecting');
    expect(link.hold.value).toBeNull();
    link.straighten();
    // It counts from another start once it's back.
    cube.tilt({ w: Math.SQRT1_2, x: Math.SQRT1_2, y: 0, z: 0 });
    const start = link.tiltStart;
    cube.away = false;
    await until(() => link.status.value === 'on');
    await new Promise((done) => setTimeout(done, 400));
    expect(link.hold.value).toBeNull();
    expect(link.tiltStart).toBeGreaterThan(start);
  });

  const listener = () => {
    const heard: string[] = [];
    const listen: CubeListener = {
      cubeState: (state) => heard.push(isSolved(state) ? 'solved' : 'state'),
      cubeTurn: ({ turn }: CubeMove) => heard.push(turn),
      cubeTilt: () => {},
      cubeGone: () => heard.push('gone'),
    };
    return { heard, listen };
  };

  it('gives the cube to whoever asked last, and back again', async () => {
    const { link, simulator } = setUp();
    const [solve, drill] = [listener(), listener()];
    link.follow(solve.listen);
    await simulator.connect();
    simulator.turn('R');
    await until(() => link.turns.value.length === 1);
    const release = link.follow(drill.listen);
    simulator.turn('U');
    await until(() => link.turns.value.length === 2);
    release();
    simulator.turn('F');
    await until(() => link.turns.value.length === 3);
    expect(solve.heard).toEqual(['solved', 'R', 'gone', 'state', 'F']);
    expect(drill.heard).toEqual(['state', 'U', 'gone']);
  });

  it('says in plain words what any kind of failure means', () => {
    const named = (name: string, message: string) => Object.assign(new Error(message), { name });
    expect(explain(new Error('BLE permission denied'))).toContain('Allow Bluetooth');
    expect(explain(named('NotAllowedError', 'x'))).toContain('Allow Bluetooth');
    expect(explain(named('NotFoundError', 'Bluetooth adapter not available.'))).toBe('Turn on Bluetooth, then connect.');
    expect(explain(new Error('BLE unsupported'))).toContain('no Bluetooth');
    expect(explain(named('NetworkError', 'GATT Server is disconnected.'))).toBe('Turn a side to wake the cube, then connect.');
    expect(explain(new Error('Failed to connect.'))).toBe('Turn a side to wake the cube, then connect.');
    expect(explain(new Error('something new'))).toBe('Couldn’t connect: something new');
    expect(explain(new CubeError('Exactly this.'))).toBe('Exactly this.');
  });

  it('says what went wrong, and lets you try again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail = true;
    const cube = new SimulatedCube();
    const link = new CubeLink({
      picture: picture(),
      open: async () => { if (fail) throw new CubeError('No cube found.'); return cube; },
    });
    await link.connect();
    expect([link.status.value, link.problem.value]).toEqual(['off', 'No cube found.']);
    fail = false;
    await link.connect();
    expect([link.status.value, link.problem.value]).toEqual(['on', '']);
    expect(new CubeLink({ open: null, picture: picture() }).status.value).toBe('unsupported');
    error.mockRestore();
  });

  it('waits for the cube from last time without a word, but not after it was disconnected on purpose', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const cube = new SimulatedCube();
    const known = vi.fn(async () => cube.reopen());
    const link = new CubeLink({ picture: picture(), open: async () => cube, known });
    cube.away = true;
    await link.find();
    expect([link.status.value, link.problem.value]).toEqual(['off', '']);
    cube.away = false;
    await link.find();
    expect(link.status.value).toBe('on');
    await link.disconnect();
    expect(link.status.value).toBe('off');
    await link.find();
    expect(known).toHaveBeenCalledTimes(2);
    expect(link.problem.value).toBe('');
    error.mockRestore();
  });

  it('asks for the address when it can’t be read', async () => {
    const cube = new SimulatedCube();
    let typed: string | null = null;
    const link = new CubeLink({
      picture: picture(),
      open: async (ask) => { typed = await ask('GAN'); return cube; },
    });
    const connecting = link.connect();
    expect(link.asking.value).not.toBeNull();
    link.asking.value!.answer('AB:12:34:56:78:9A');
    await connecting;
    expect(typed).toBe('AB:12:34:56:78:9A');
    expect(link.asking.value).toBeNull();
  });
});

describe('the picture', () => {
  it('shows the real cube again after a page borrowed it', () => {
    const { picture, shown } = setUp();
    picture.attach(null as unknown as HTMLElement);
    const scrambled = applyTurns(SOLVED, 'R U');
    picture.live.show(applyTurns(SOLVED, 'R'));
    const borrowed = picture.borrow();
    borrowed.show(SOLVED);
    // The real cube goes on in the meantime, unseen.
    picture.live.turn(parseTurn('U'));
    expect(shown.at(-1)).toBe(SOLVED);
    borrowed.release();
    expect(shown.at(-1)).toBe(scrambled);
  });
});

describe('the next turn on the cube', () => {
  it('comes back after a page borrowed the picture', () => {
    const { picture, view } = setUp();
    const asked: (string | null)[] = [];
    view.next = (turn, wrong) => asked.push(turn && turn.face + (wrong ? ' wrong' : ''));
    picture.attach(null as unknown as HTMLElement);
    picture.live.next(parseTurn('R'), true);
    const borrowed = picture.borrow();
    picture.live.next(parseTurn('U'));
    borrowed.release();
    // A borrower starts with nothing marked.
    expect(asked).toEqual([null, 'R wrong', null, 'U']);
  });

  it('is put back with everything else a page changed', () => {
    const { picture, view } = setUp();
    const told: unknown[] = [];
    Object.assign(view, {
      setTurn: (...turn: unknown[]) => told.push(['turn', ...turn]), highlight: (lit: unknown) => told.push(['lit', lit]),
      lookAt: (pieces: unknown) => { told.push(['look', pieces]); return true; }, setHold: (hold: unknown) => told.push(['hold', hold]),
    });
    picture.live.highlight({ pieces: ['UB'] });
    picture.attach(null as unknown as HTMLElement);
    expect(told.splice(0)).toEqual([['hold', SOLVING_HOLD], ['lit', { pieces: ['UB'] }], ['look', null]]);
    const borrowed = picture.borrow();
    expect(told.splice(0)).toEqual([['lit', null], ['look', null]]);
    borrowed.highlight({ colour: 'D' });
    borrowed.lookAt(['DB']);
    borrowed.setHold({ up: 'D', front: 'F' });
    borrowed.setTurn('R', 0.4);
    const over = picture.borrow();
    told.splice(0);
    over.release();
    expect(told.splice(0)).toEqual([['turn', 'R', 0.4], ['hold', { up: 'D', front: 'F' }], ['lit', { colour: 'D' }], ['look', ['DB']]]);
    borrowed.release();
    expect(told).toEqual([['hold', SOLVING_HOLD], ['lit', { pieces: ['UB'] }], ['look', null]]);
  });
});

describe('settings', () => {
  it('remember what was chosen', async () => {
    const store = newStore();
    const settings = new Settings(store);
    await settings.loaded();
    settings.inspection.value = true;
    settings.of('goal', 45).value = 40;
    await until(() => true);
    const later = new Settings(store);
    const goal = later.of('goal', 45);
    expect(goal.value).toBe(45);
    await later.loaded();
    expect([later.inspection.value, goal.value]).toEqual([true, 40]);
    expect(later.of('goal', 1)).toBe(goal);
  });
});

describe('settings from an older version', () => {
  it('are still there, and in a backup from then on', async () => {
    const store = newStore();
    await store.set('inspection', true);
    await store.set('sessionMinutes', 5);
    const settings = new Settings(store);
    await settings.loaded();
    expect([settings.inspection.value, settings.minutes.value]).toEqual([true, 5]);
    await until(() => true);
    expect((await store.notes<{ key: string }>('setting')).map(({ data }) => data.key).sort()).toEqual(['inspection', 'sessionMinutes']);
    // Opening it again writes nothing.
    const { length } = await store.waiting('github');
    const updated = (await store.notes('setting')).map(({ updatedAt }) => updatedAt);
    await new Settings(store).loaded();
    expect((await store.notes('setting')).map(({ updatedAt }) => updatedAt)).toEqual(updated);
    expect(await store.waiting('github')).toHaveLength(length);
  });
});

describe('online backup', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function withSolves(count: number, store = newStore()) {
    const { start, turns } = pretendSolve(50, repeatable(1));
    for (let i = 0; i < count; i++) {
      const id = `solve-${i}`;
      await store.add(
        { id, at: new Date(i).toISOString(), time: 50_000, penalty: '', scramble: '', turns: 60, thinking: 0, complete: true, updatedAt: 1, deletedAt: null },
        { id, start, turns: turns.map(({ turn }) => turn).join(' '), times: turns.map(({ at }) => at), tilt: [], cube: 'GAN' },
      );
    }
    const library = new Library(store, () => {});
    await library.reload();
    return { store, library, backup: new OnlineBackup(store, library) };
  }
  /** The parts of a page that say it's online or in front again. */
  function page() {
    const target = new EventTarget();
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
    vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target));
    return target;
  }

  it('starts with a key, and then everything is safe', async () => {
    page();
    const { files } = github({ private: true });
    const { backup } = await withSolves(3);
    await backup.start();
    expect([backup.state.value, backup.waiting.value, backup.safe.value]).toEqual(['off', 3, false]);
    expect(await backup.connect(' good ')).toBe(true);
    await until(() => backup.safe.value);
    expect(files.size).toBe(1);
    expect(backup.outcome.value).toEqual({ asked: 'connect', text: 'Connected. Everything is backed up.', failed: false });
    expect(backup.busy.value).toBe('');
  });

  it('says so when the key is wrong, and keeps it out', async () => {
    page();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    github({ private: true });
    const { backup, store } = await withSolves(1);
    await backup.start();
    expect(await backup.connect('bad')).toBe(false);
    expect(backup.outcome.value).toMatchObject({ asked: 'connect', failed: true });
    expect(await store.setting('githubKey')).toBeUndefined();
    expect([backup.state.value, backup.safe.value]).toEqual(['off', false]);
  });

  it('only says everything is backed up once it is, also after opening offline', async () => {
    const window = page();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { backup, store } = await withSolves(2);
    await store.set('githubKey', 'good');
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
    await backup.start();
    expect([backup.state.value, backup.safe.value]).toEqual(['on', false]);
    expect(backup.problem.value).toContain('GitHub');
    expect(await backup.now()).toBe(false);
    expect(backup.outcome.value).toMatchObject({ failed: true });

    const { files } = github({ private: true });
    expect(await backup.now()).toBe(true);
    expect(files.size).toBe(1);
    expect([backup.waiting.value, backup.problem.value, backup.safe.value]).toEqual([0, '', true]);
    // Being online again changes nothing: it's already running.
    window.dispatchEvent(new Event('online'));
    await until(() => backup.safe.value);
    expect(files.size).toBe(1);
  });

  it('brings everything back on a new phone', async () => {
    page();
    github({ private: true });
    const old = await withSolves(4);
    await old.backup.connect('good');
    const phone = await withSolves(0);
    expect(await phone.backup.connect('good')).toBe(true);
    expect(phone.backup.outcome.value!.text).toBe('Connected. 4 solves added or updated.');
    expect(phone.library.current.value).toHaveLength(4);
    expect(await phone.library.recording('solve-2')).toEqual(await old.library.recording('solve-2'));
    expect(await phone.backup.restore()).toBe(true);
    expect(phone.backup.outcome.value!.text).toContain('Nothing new');
    await phone.backup.forget();
    expect(phone.backup.state.value).toBe('off');
    expect(phone.library.current.value).toHaveLength(4);
  });
});
