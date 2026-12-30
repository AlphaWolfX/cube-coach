import './styles.css';
import { Capacitor } from '@capacitor/core';
import { SimulatedCube } from './bluetooth/simulated';
import { setUpConnection } from './connection';
import { Library } from './library';
import { $, show } from './pages/dom';
import { setUpHistoryPage } from './pages/history';
import { BackupSettings } from './pages/settings';
import { addSimulatorButtons } from './pages/simulator';
import { setUpSolvePage } from './pages/solve';
import { startScrambler } from './scramble/scrambler';
import { SolveFlow } from './solve/flow';
import { Backup } from './storage/backup';
import { FilesBackup } from './storage/files';
import { Store } from './storage/store';

const simulator = new URLSearchParams(location.search).has('simulate') ? new SimulatedCube() : null;
const native = Capacitor.isNativePlatform();

// Pretend solves never mix with real ones.
const store = new Store(simulator ? 'cube-coach-simulated' : 'cube-coach', native ? ['github', 'files'] : ['github']);
const files = native ? new Backup(store, new FilesBackup()) : null;

const library = new Library(store, () => update(), () => {
  files?.run().catch(console.error);
  backup.saved();
});
const backup = new BackupSettings(store, library);

let inspection = false;
const flow = new SolveFlow({
  scrambler: startScrambler(),
  save: (solve, recording) => void library.add(solve, recording),
  changed: () => update(),
  inspection: () => inspection,
});

const updateSolve = setUpSolvePage(flow, library);
const updateHistory = setUpHistoryPage(library);
function update(): void {
  updateSolve();
  updateHistory();
}

$('save-again').addEventListener('click', () => void library.saveUnsaved());
$<HTMLInputElement>('inspection').addEventListener('change', (event) => {
  inspection = (event.target as HTMLInputElement).checked;
  void store.set('inspection', inspection);
  update();
});

function openPage(): void {
  const page = ['history', 'settings'].find((name) => location.hash === `#${name}`) ?? 'solve';
  for (const name of ['solve', 'history', 'settings']) {
    $(`page-${name}`).hidden = name !== page;
    if (name === page) $(`tab-${name}`).setAttribute('aria-current', 'page');
    else $(`tab-${name}`).removeAttribute('aria-current');
  }
  scrollTo(0, 0);
  update();
}
addEventListener('hashchange', openPage);

setUpConnection(flow, simulator);
if (simulator) addSimulatorButtons(simulator, flow);
openPage();

async function start(): Promise<void> {
  // Asks the browser not to clear this app's data when space runs low.
  void navigator.storage?.persist?.().catch(() => {});
  inspection = (await store.setting<boolean>('inspection')) ?? false;
  $<HTMLInputElement>('inspection').checked = inspection;
  await library.reload();
  if (files) {
    if (!library.solves.length) {
      await files.restore();
      await library.reload();
    }
    files.run().catch(console.error);
  }
  await store.clearOldDeleted();
  if (simulator) $('backup-section').hidden = true;
  else await backup.start();
}
start().catch((error: Error) => {
  console.error(error);
  show('storage-problem', `Saved solves couldn’t be opened: ${error.message}`);
});
