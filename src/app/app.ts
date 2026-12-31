import { Capacitor } from '@capacitor/core';
import { type Signal, computed, effect, signal } from '@preact/signals';
import { askWorker } from '../background';
import { openKnownCube, openNativeCube } from '../bluetooth/native';
import { SimulatedCube } from '../bluetooth/simulated';
import { openWebCube, webBluetoothAvailable } from '../bluetooth/web';
import { type Face, parseTurn } from '../cube/state';
import { Cues } from '../cues';
import { type Scrambler, startScrambler } from '../scramble/scrambler';
import { Backup } from '../storage/backup';
import { FilesBackup } from '../storage/files';
import { Store } from '../storage/store';
import type { AskCoach, answers } from './answers';
import { OnlineBackup } from './backup';
import { createPicture } from './cube';
import { SolveFiles } from './files';
import { Library } from './library';
import { CubeLink } from './link';
import type { Picture } from './picture';
import { Simulator } from './pretend';
import { Progress } from './progress';
import { Reviews } from './reviews';
import { Settings } from './settings';
import { shareFile } from './share';
import { Solving } from './solving';
import { Stuck } from './stuck';
import { Training } from './training';
import { watchForUpdates } from './updating';
import type { Updates } from '../updates';
import type { Seen } from '../view3d';
import { endOf, holdAt } from './walk';

/** Everything the app knows and can do. Pages read its signals and call its methods. */
export interface App {
  /** The connection: `link.status.value`, `link.connect()`, `link.follow(listener)`. */
  link: CubeLink;
  /** The 3D cube. It shows the real one unless a page borrows it. */
  picture: Picture;
  /** The solve that's running, the scramble before it and the result after. */
  solving: Solving;
  /** The case they're stuck on in that solve, and the way out: `stuck.help()`. */
  stuck: Stuck;
  library: Library;
  settings: Settings;
  /** Averages, the steps of every solve and what's usual. */
  progress: Progress;
  /** Any stored solve, taken apart: `reviews.of(solve)`. */
  reviews: Reviews;
  /** The coaches' slow questions, in the background: `ask('planCross', state)`. All of them are in `answers.ts`. */
  ask: AskCoach;
  /** Turns from one cube to another, in the background. About 20 of them, so a coach's own short set-up is better if there is one. */
  path: Scrambler['path'];
  /** Sound, touch and voice. It already hears the cube. */
  cues: Cues;
  /** Import and export. */
  files: SolveFiles;
  /** Null with a pretend cube, whose solves aren't worth keeping. */
  backup: OnlineBackup | null;
  /** For notes: `store.saveNote(kind, data)`. */
  store: Store;
  simulator: Simulator | null;
  /** Practice. While it's null there's no Train tab, because it would lead nowhere. */
  training: Signal<Training | null>;
  /** When this version was made, in milliseconds. */
  version: number;
  /** Keeps the installed app as new as the published one. Null in a browser, which loads the newest anyway. */
  updates: Updates | null;
  /** Reads what's stored. Again, if it didn't work the first time. */
  open(): Promise<void>;
}

export function createApp({ simulate = false } = {}): App {
  const native = Capacitor.isNativePlatform();
  // Pretend solves never mix with real ones.
  const store = new Store(simulate ? 'cube-coach-simulated' : 'cube-coach', native ? ['github', 'files'] : ['github']);
  const copies = native ? new Backup(store, new FilesBackup()) : null;

  const saved = () => {
    copies?.run().catch(console.error);
    backup?.saved();
  };
  const library = new Library(store, () => {
    saved();
    // Storing works again, so the earlier solves may be readable too.
    if (library.problem.peek()) void open();
  });
  const backup = simulate ? null : new OnlineBackup(store, library);
  const settings = new Settings(store);
  // With a pretend cube, what's drawn can be asked for afterwards: the last minute or so.
  const frames: Seen[] = [];
  const picture = createPicture(simulate ? (seen) => { if (frames.push(seen) > 6_000) frames.splice(0, 2_000); } : undefined);
  const ask = askWorker<typeof answers>(new Worker(new URL('./answers.worker.ts', import.meta.url), { type: 'module' }));
  const progress = new Progress(library, store, ask);
  const files = new SolveFiles({ store, library, ask, share: shareFile, saved });
  const reviews = new Reviews({
    ask, library, store, tiltStart: () => link.tiltStart, theirs: () => Object.values(training.peek()?.taught.peek() ?? {}).filter((alg) => alg !== undefined),
  });
  const cues = new Cues();
  effect(() => { cues.settings = settings.cues.value; });

  const cube = simulate ? new SimulatedCube() : null;
  const link: CubeLink = new CubeLink({
    open: cube ? (ask) => simulator!.open(ask) : native ? openNativeCube : webBluetoothAvailable() ? openWebCube : null,
    known: native && !cube ? openKnownCube : undefined,
    picture: picture.live,
    keepScreenOn: () => keepScreenOn(),
    gone: () => cues.hush(),
  });
  const simulator: Simulator | null = cube && new Simulator(cube, {
    connect: () => link.connect(),
    isConnected: () => link.status.peek() === 'on',
    isSolving: () => solving.phase.peek() === 'solving',
    turnsLeft: () => (['scrambling', 'ready'].includes(solving.phase.peek()) ? solving.turns.peek().map(({ text }) => text) : null),
    // While a cross is planned the cube shows no turn, and yet one is due.
    turnShown: () => picture.live.coming ?? (stuck.plan.peek() && stuck.next.peek() ? parseTurn(stuck.next.peek()!.text) : null),
    heldAs: () => (link.hold.peek() && link.grip.peek()) ?? link.asked.peek(),
    sureOfHold: () => { if (!link.hold.peek()) link.recentre(link.asked.peek()); },
    holdWanted: () => {
      const shown = stuck.shown.peek();
      return shown && { now: holdAt(shown.walk, shown.done), then: endOf(shown.walk).hold };
    },
    turnsKnown: () => {
      const go = training.peek()?.current;
      return go?.asks.peek() ? null : go?.ahead ?? [];
    },
    add: async (entries) => {
      await store.merge(entries);
      await library.reload();
    },
    nextPart: async () => training.peek()?.session().next(),
    newScramble: () => {
      solving.stop();
      solving.skip();
    },
  });
  if (simulator) {
    simulator.frames = frames;
    const add = store.add.bind(store);
    store.add = (solve, recording) => (simulator.savingFails.peek() ? Promise.reject(new Error('Pretending there’s no room')) : add(solve, recording));
  }
  const real = startScrambler();
  const asAsked = (face: Face) => link.turnedAsAsked(face);
  const isCoached = signal(false);
  const stuck = new Stuck({ ask, cues, link, training: () => training.peek(), helper: computed(() => ({ on: isCoached.value, when: settings.coaching.value })) });
  const solving: Solving = new Solving({
    scrambler: simulator?.scrambler(real) ?? real,
    library, settings, progress, reviews, cues, stuck, asAsked, isCoached, side: () => { const { grip, hold } = link; return grip.peek() && { up: grip.peek()!.up, sure: hold.peek() !== null }; },
  });

  const training = signal<Training | null>(null);
  /** Solving doesn't touch the screen, so the phone would otherwise lock. Not every browser allows this. */
  const keepScreenOn = () => {
    if (link.status.peek() === 'on' && !document.hidden) navigator.wakeLock?.request('screen').catch(() => {});
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    keepScreenOn();
    void link.find();
    training.peek()?.wake();
  });
  void link.find();

  async function open(): Promise<void> {
    // What went wrong is in library.problem.
    if (!await library.reload().then(() => true, console.error)) return;
    // The solves are there. If any of the rest fails, that shouldn't stop the others or hide them.
    const rest = [
      async () => {
        if (await copies?.restoreOnce()) await library.reload();
      },
      () => library.recoverUnfinished(),
      () => copies?.run(),
      () => reviews.warmUp(),
      () => store.clearOldDeleted(),
      () => backup?.start(),
    ];
    for (const step of rest) await Promise.resolve().then(step).catch(console.error);
  }

  /** Opens practice, and reads it again after a backup was restored, because that may have brought more. */
  let opening = Promise.resolve();
  effect(() => {
    if (!library.reloads.value) return;
    opening = opening.then(async () => {
      if (training.peek()) return training.peek()!.reload();
      training.value = await Training.open({ ask, path: real.path, link, settings, progress, notes: store, cues, asAsked, saved });
    }).catch(console.error);
  });
  // That may have brought other choices too.
  effect(() => { if (library.reloads.value) settings.reload().catch(console.error); });
  // Asks the browser not to clear this app's data when space runs low.
  void navigator.storage?.persist?.().catch(() => {});
  void open();
  const updates = native ? watchForUpdates({ link, solving, cues }, { look: !simulate }) : null;

  return { link, picture, solving, stuck, library, settings, progress, reviews, ask, path: real.path, cues, files, backup, store, simulator, training, version: __MADE__, updates, open };
}
