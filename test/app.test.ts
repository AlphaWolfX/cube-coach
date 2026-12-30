import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CubeMove } from '../src/bluetooth/session';
import { SimulatedCube } from '../src/bluetooth/simulated';
import { CubeError } from '../src/bluetooth/transport';
import { explain } from '../src/bluetooth/trouble';
import { OnlineBackup } from '../src/app/backup';
import { Library } from '../src/app/library';
import { type CubeListener, CubeLink } from '../src/app/link';
import { type DrawnCube, Picture } from '../src/app/picture';
import { Simulator, pretendSolve, repeatable } from '../src/app/pretend';
import { Settings } from '../src/app/settings';
import { STEP_ORDER, Solving, stepsOf } from '../src/app/solving';
import { findTakeaway } from '../src/app/takeaway';
import { startTracker, stepsDone } from '../src/app/tracker';
import type { SolveSteps, StepKind } from '../src/ui';
import { SOLVED, applyTurns, isSolved, parseTurn } from '../src/cube/state';
import { pathBetween } from '../src/scramble/generate';
import { Store } from '../src/storage/store';
import { github } from './github';

// The scrambles need tables that take a moment to work out, once.
beforeAll(() => { pathBetween(SOLVED, applyTurns(SOLVED, 'R')); }, 60_000);

let stores = 0;
const newStore = () => new Store(`app-test-${++stores}`, ['github']);
const until = (check: () => boolean) => vi.waitFor(() => { if (!check()) throw new Error('Not yet'); }, { timeout: 20_000, interval: 5 });

/** The whole app without a screen: a pretend cube, real storage, real scrambles. */
function setUp() {
  const store = newStore();
  const saved = vi.fn();
  const library = new Library(store, saved);
  const settings = new Settings(store);
  const cube = new SimulatedCube();
  const shown: string[] = [];
  const view: DrawnCube = { show: (state) => shown.push(state), turn: () => {}, hold: () => {} };
  const picture = new Picture(() => view, 1);
  const link = new CubeLink({ open: async () => cube, picture: picture.live });
  const simulator: Simulator = new Simulator(cube, {
    connect: () => link.connect(),
    turnsLeft: () => (['scrambling', 'ready'].includes(solving.phase.peek()) ? solving.turns.peek().map(({ text }) => text) : null),
    add: async (entries) => { await store.merge(entries); await library.reload(); },
  }, repeatable(5));
  const scrambler = simulator.scrambler({ scramble: async () => 'R', path: async (from, to) => pathBetween(from, to) });
  const solving: Solving = new Solving({ scrambler, library, settings, held: () => link.heldAsUsual() });
  return { store, saved, library, settings, cube, picture, view, shown, link, simulator, solving };
}

describe('pretend solves', () => {
  it('really solve the cube, one CFOP step after another', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { start, turns } = pretendSolve(50, repeatable(seed), seed % 3 === 0);
      expect(isSolved(applyTurns(start, turns.map(({ turn }) => turn).join(' ')))).toBe(true);
      const tracker = startTracker(start);
      let ends: readonly number[] = [];
      for (const { turn, at } of turns) ends = tracker.turn(turn, at);
      expect(ends.length).toBe(STEP_ORDER.length);
      expect([...ends].sort((a, b) => a - b)).toEqual(ends);
      expect(ends[6]).toBe(50_000);
      if (seed % 3 === 0) expect(ends[5]).toBe(ends[4]);
    }
  });
});

describe('following the steps', () => {
  it('counts a step once, though putting in a pair breaks the cross for a moment', () => {
    const start = applyTurns(SOLVED, "R U R'");
    expect(stepsDone(start)).toBeLessThan(5);
    const tracker = startTracker(applyTurns(SOLVED, "F R U R' F'"));
    const ends = "F R U' R' F'".split(' ').map((turn, i) => tracker.turn(turn, i * 100).length);
    expect(ends[4]).toBe(7);
    ends.slice(1).forEach((count, i) => expect(count).toBeGreaterThanOrEqual(ends[i]));
  });
});

describe('a solve from start to finish', { timeout: 30_000 }, () => {
  it('connects, scrambles, solves, saves and starts again', async () => {
    const { link, library, solving, simulator, store, saved } = setUp();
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
    const { steps, status, elapsed } = solving.steps.value;
    expect(status).toBe('done');
    expect(steps.reduce((sum, { time }) => sum + time!, 0)).toBe(solve.time);
    expect(elapsed()).toBe(solve.time);
    await until(() => saved.mock.calls.length === 1);
    expect((await store.all()).map(({ id }) => id)).toEqual([solve.id]);
    expect(library.current.value).toEqual([solve]);
    expect(stepsOf(solve, (await library.recording(solve.id))!, steps.map(({ usual }) => usual))!.steps).toEqual(steps);

    // The next scramble begins with any turn, and that turn isn't a mistake.
    await until(() => solving.phase.value === 'scrambling');
    simulator.turn('U');
    await until(() => solving.screen.value === 'scrambling');
    expect(solving.turns.value.some(({ wrong }) => wrong)).toBe(false);
    expect(solving.steps.value.status).toBe('ready');
    stop();
    expect(solving.phase.value).toBe('no-cube');
  });

  it('keeps a solve as a DNF when the cube disconnects, with the steps so far', async () => {
    const { link, solving, simulator, cube, library } = setUp();
    link.follow(solving);
    await simulator.connect();
    await simulator.scramble(1);
    await until(() => solving.phase.value === 'ready');
    await simulator.solve(0.4, 0.25);
    await until(() => solving.steps.value.steps[0].time !== null);
    await cube.close();
    expect(link.status.value).toBe('off');
    expect(library.current.value[0].penalty).toBe('DNF');
    expect(solving.screen.value).toBe('finished');
    expect(solving.steps.value.status).toBe('stopped');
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
    await simulator.solve(0.3, 0.15);
    await until(() => solving.screen.value === 'solving');
    solving.stop();
    expect(solving.screen.value).toBe('finished');
    expect(solving.finished.value!.penalty).toBe('DNF');
    await until(() => library.unsaved.value.length === 0);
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
    await until(() => solving.screen.value === 'finished' && library.unsaved.value.length === 1);
    const { id } = solving.finished.value!;
    expect(await store.all()).toEqual([]);
    add.mockRestore();
    await library.saveUnsaved();
    expect(library.unsaved.value).toEqual([]);
    expect((await store.all()).map((solve) => solve.id)).toEqual([id]);
    error.mockRestore();
  });

  it('takes the first right turn of a scramble as white up, green in front', async () => {
    const { link, solving, simulator } = setUp();
    link.follow(solving);
    await simulator.connect();
    await until(() => solving.screen.value === 'scrambling');
    simulator.tilt(0);
    simulator.tilt(90);
    await until(() => link.grip.value?.up === 'R' || link.grip.value?.up === 'L' || link.grip.value?.front !== 'F');
    // It lay there differently when it connected. A wrong turn says nothing about how it's held.
    simulator.wrongTurn();
    await until(() => solving.turns.value[0].wrong === true);
    expect(link.grip.value).not.toEqual({ up: 'U', front: 'F' });
    await simulator.scramble(1);
    await until(() => solving.screen.value === 'ready');
    expect(link.grip.value).toEqual({ up: 'U', front: 'F' });
    // Once it's known, turning the whole cube is just that.
    simulator.tilt(90);
    await until(() => link.grip.value?.up !== 'U' || link.grip.value?.front !== 'F');
    link.heldAsUsual();
    expect(link.grip.value).not.toEqual({ up: 'U', front: 'F' });
  });

  it('learns the solver’s own pace', async () => {
    const { solving, simulator, library } = setUp();
    await simulator.fill(20);
    await solving.learnPace();
    const total = solving.usual.value.reduce((a, b) => a + b);
    const latest = library.current.value.slice(0, 12).map(({ time }) => time);
    expect(total).toBeGreaterThan(Math.min(...latest) * 0.9);
    expect(total).toBeLessThan(Math.max(...latest));
    expect(solving.steps.value.steps.map(({ usual }) => usual)).toEqual(solving.usual.value);
  });
});

describe('the one thing to say about a solve', () => {
  const KINDS: StepKind[] = ['cross', 'pair', 'pair', 'pair', 'pair', 'oll', 'pll'];
  /** Seconds each step took and was thought about, by a solver who usually takes 7 for each. */
  const say = (took: number[], thought: number[] = [], compare = true) => {
    const steps: SolveSteps = {
      status: 'done', elapsed: () => 0,
      steps: KINDS.map((kind, i) => ({ kind, usual: 7_000, time: took[i] * 1_000, thinking: (thought[i] ?? 0) * 1_000 })),
    };
    return findTakeaway(null as never, null as never, steps, compare);
  };

  it('is what cost the most', () => {
    expect(say([7, 7, 7, 9, 7, 7, 7], [0, 1, 1, 5, 2])).toEqual({ text: 'You looked for pair 3 for 5 seconds.', step: 3 });
    expect(say([7, 7, 7, 7, 7, 12, 7], [0, 2, 2, 3, 2])).toEqual({ text: 'OLL took 5 seconds longer than usual.', step: 5 });
    expect(say([11, 7, 7, 7, 7, 7, 7])).toEqual({ text: 'The cross took 4 seconds longer than usual.', step: 0 });
  });

  it('is how the whole solve compares when nothing stands out, and nothing before that’s known', () => {
    expect(say([6, 6, 7, 7, 6, 7, 6])).toEqual({ text: '4 seconds faster than usual.', step: null });
    expect(say([7, 7, 7, 7, 7, 7, 7])).toBeNull();
    expect(say([12, 7, 7, 7, 7, 7, 7], [], false)).toBeNull();
    expect(findTakeaway(null as never, null as never, null, true)).toBeNull();
  });
});

describe('the connection', () => {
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
      picture: { show: () => {}, turn: () => {}, hold: () => {} },
      open: async () => { if (fail) throw new CubeError('No cube found.'); return cube; },
    });
    await link.connect();
    expect([link.status.value, link.problem.value]).toEqual(['off', 'No cube found.']);
    fail = false;
    await link.connect();
    expect([link.status.value, link.problem.value]).toEqual(['on', '']);
    expect(new CubeLink({ open: null, picture: { show: () => {}, turn: () => {}, hold: () => {} } }).status.value).toBe('unsupported');
    error.mockRestore();
  });

  it('asks for the address when it can’t be read', async () => {
    const cube = new SimulatedCube();
    let typed: string | null = null;
    const link = new CubeLink({
      picture: { show: () => {}, turn: () => {}, hold: () => {} },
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
    expect(asked).toEqual([null, 'R wrong', 'U']);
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
    expect([later.inspection.value, goal.value, later.steps.value]).toEqual([true, 40, 'ring']);
    expect(later.of('goal', 1)).toBe(goal);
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
    const shared: string[] = [];
    const backup = new OnlineBackup(store, library, async (_, text) => { shared.push(text); return 'Exported.'; });
    return { store, library, backup, shared };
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
    expect(backup.outcome.value).toEqual({ text: 'Connected. Everything is backed up.', failed: false });
    expect(backup.busy.value).toBe('');
  });

  it('says so when the key is wrong, and keeps it out', async () => {
    page();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    github({ private: true });
    const { backup, store } = await withSolves(1);
    await backup.start();
    expect(await backup.connect('bad')).toBe(false);
    expect(backup.outcome.value).toMatchObject({ failed: true });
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

  it('exports a file that can be imported somewhere else', async () => {
    const from = await withSolves(3);
    expect(await from.backup.export()).toBe(true);
    const to = await withSolves(0);
    expect(await to.backup.import({ text: async () => `${from.shared[0]}\nnonsense` })).toBe(true);
    expect(to.library.current.value).toHaveLength(3);
    expect(to.backup.outcome.value!.text).toBe('3 solves added or updated. 1 line couldn’t be read.');
  });
});
