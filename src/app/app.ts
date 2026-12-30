import { Capacitor } from '@capacitor/core';
import { signal } from '@preact/signals';
import { openNativeCube } from '../bluetooth/native';
import { SimulatedCube } from '../bluetooth/simulated';
import { openWebCube, webBluetoothAvailable } from '../bluetooth/web';
import { CubeView } from '../cube/view';
import { startScrambler } from '../scramble/scrambler';
import { Backup } from '../storage/backup';
import { FilesBackup } from '../storage/files';
import { Store } from '../storage/store';
import { OnlineBackup } from './backup';
import { Library } from './library';
import { CubeLink } from './link';
import { Picture } from './picture';
import { Simulator } from './pretend';
import { Settings } from './settings';
import { shareFile } from './share';
import { Solving } from './solving';

/** Everything the app knows and can do. Pages read its signals and call its methods. */
export interface App {
  /** The connection: `link.status.value`, `link.connect()`, `link.follow(listener)`. */
  link: CubeLink;
  /** The 3D cube. It shows the real one unless a page borrows it. */
  picture: Picture;
  /** The solve that's running, the scramble before it and the result after. */
  solving: Solving;
  library: Library;
  settings: Settings;
  /** Null with a pretend cube, whose solves aren't worth keeping. */
  backup: OnlineBackup | null;
  /** For notes: `store.saveNote(kind, data)`. */
  store: Store;
  simulator: Simulator | null;
  /** Set if saved solves couldn't be opened. */
  problem: { readonly value: string };
}

export function createApp({ simulate = false } = {}): App {
  const native = Capacitor.isNativePlatform();
  // Pretend solves never mix with real ones.
  const store = new Store(simulate ? 'cube-coach-simulated' : 'cube-coach', native ? ['github', 'files'] : ['github']);
  const files = native ? new Backup(store, new FilesBackup()) : null;
  const problem = signal('');

  const library = new Library(store, () => {
    files?.run().catch(console.error);
    backup?.saved();
  });
  const backup = simulate ? null : new OnlineBackup(store, library, shareFile);
  const settings = new Settings(store);
  const picture = new Picture((host) => new CubeView(host), CubeView.share, CubeView.middle);

  const cube = simulate ? new SimulatedCube() : null;
  const link: CubeLink = new CubeLink({
    open: cube ? (ask) => simulator!.open(ask) : native ? openNativeCube : webBluetoothAvailable() ? openWebCube : null,
    picture: picture.live,
    keepScreenOn: () => keepScreenOn(() => link.status.peek() === 'on'),
  });
  const simulator: Simulator | null = cube && new Simulator(cube, {
    connect: () => link.connect(),
    turnsLeft: () => (['scrambling', 'ready'].includes(solving.phase.peek()) ? solving.turns.peek().map(({ text }) => text) : null),
    add: async (entries) => {
      await store.merge(entries);
      await library.reload();
      await solving.learnPace();
    },
    forgetHold: () => { held.value = false; },
  });
  if (simulator) {
    const add = store.add.bind(store);
    store.add = (solve, recording) => (simulator.savingFails.peek() ? Promise.reject(new Error('Pretending there’s no room')) : add(solve, recording));
  }
  const real = startScrambler();
  /** Whether they've once followed a scramble, and so know how to hold the cube for it. */
  const held = settings.of('held', simulate);
  const solving: Solving = new Solving({
    scrambler: simulator?.scrambler(real) ?? real,
    library,
    settings,
    held: () => { link.heldAsUsual(); held.value = true; },
  });

  async function start(): Promise<void> {
    // Asks the browser not to clear this app's data when space runs low.
    void navigator.storage?.persist?.().catch(() => {});
    await library.reload();
    if (files) {
      if (!library.solves.peek().length) {
        await files.restore();
        await library.reload();
      }
      files.run().catch(console.error);
    }
    // Nice to know, but nothing that matters should wait for it.
    solving.learnPace().catch(console.error);
    await store.clearOldDeleted();
    await backup?.start();
  }
  start().catch((error: Error) => {
    console.error(error);
    problem.value = `Saved solves couldn’t be opened: ${error.message}`;
  });

  return { link, picture, solving, library, settings, backup, store, simulator, problem };
}

/** Solving doesn't touch the screen, so the phone would otherwise lock. Not every browser allows this. */
function keepScreenOn(wanted: () => boolean): void {
  const ask = () => { if (wanted() && !document.hidden) navigator.wakeLock?.request('screen').catch(() => {}); };
  ask();
  document.onvisibilitychange = ask;
}
