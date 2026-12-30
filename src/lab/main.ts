import { Meter } from './meter';
import './lab.css';
import { Capacitor } from '@capacitor/core';
import { Quaternion, Vector3 } from 'three';
import type { CubeSession } from '../bluetooth/session';
import { SimulatedCube } from '../bluetooth/simulated';
import { CubeError } from '../bluetooth/transport';
import { Orientation } from '../cube/orientation';
import { FACES, type Turn, formatTurn, parseTurn } from '../cube/state';
import { $, show } from '../pages/dom';
import { randomState } from '../scramble/generate';
import { ENTRY_NAMES, type EntryName, isAvailable, isBuilt } from './entries';
import { canConnect, connectCube, keepScreenOn } from './link';
import { REFERENCES, YAW } from './references';
import { Stage } from './stage';
import { sizeOf } from './stress';
import { Tests } from './tests';

/** The white cross: its four edges and the centres they belong to. */
const CROSS = ['UF', 'UR', 'UB', 'UL', 'U', 'F', 'R', 'B', 'L'];

const options = new URLSearchParams(location.search);
const simulator = options.has('simulate') ? new SimulatedCube() : null;
const seconds = Number(options.get('seconds')) || 60;

const meter = new Meter();
const stage = new Stage(update);
const tests = new Tests(stage, seconds, seconds, update);
let session: CubeSession | null = null;
let orientation = new Orientation();

const entryButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-entry]')];
const connectButton = $<HTMLButtonElement>('connect');

function update(): void {
  for (const button of entryButtons) {
    const name = button.dataset.entry as EntryName | 'blender';
    button.disabled = name === 'blender' ? !REFERENCES.length : !isAvailable(name);
    button.setAttribute('aria-pressed', String(name === stage.chosen));
  }
  $('coach').setAttribute('aria-pressed', String(!!stage.cube.lit));
  show('test', `Test ${stage.live}`);
  connectButton.disabled = !simulator && !canConnect();
  connectButton.textContent = session ? 'Recentre' : 'Connect cube';
  $<HTMLButtonElement>('scramble').disabled = !!session;
  $<HTMLButtonElement>('turn').disabled = !!session && !simulator;
  meter.reset();
}

for (const button of entryButtons) {
  button.addEventListener('click', () => void stage.choose(button.dataset.entry as EntryName | 'blender'));
}

// --- Turning ----------------------------------------------------------------------------------

$('turn').addEventListener('click', () => {
  const move: Turn = { face: FACES[Math.floor(Math.random() * 6)], quarters: Math.random() < 0.5 ? 1 : 3 };
  if (simulator && session) simulator.turn(formatTurn(move));
  else stage.turn(move);
});

$('scramble').addEventListener('click', () => {
  stage.leaveReference();
  stage.change({ state: randomState() });
});

$('coach').addEventListener('click', () => {
  const lit = stage.cube.lit ? null : CROSS;
  stage.leaveReference();
  stage.change({ lit }, ({ entry }) => entry.highlight(lit));
  update();
});

// --- Holding: a finger, or the real cube once it's connected ----------------------------------

const PER_POINT = 0.0085;
const SCREEN_UP = new Vector3(0, 1, 0);
/** The entries show the cube turned a little, so this is what's sideways on screen. */
const SCREEN_RIGHT = new Vector3(Math.cos(YAW), 0, -Math.sin(YAW));

function hold(angle: Quaternion): void {
  stage.change({ angle: angle.clone() }, ({ entry }) => entry.hold(stage.cube.angle));
}

function dragging(area: HTMLElement, moved: (dx: number, dy: number) => void, swiped: (step: 1 | -1) => void): void {
  let from: { id: number; x: number; y: number; startX: number; startY: number } | null = null;
  area.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || tests.running) return;
    from = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY };
  });
  addEventListener('pointermove', (event) => {
    if (event.pointerId !== from?.id) return;
    moved(event.clientX - from.x, event.clientY - from.y);
    from.x = event.clientX;
    from.y = event.clientY;
  });
  const end = (event: PointerEvent) => {
    if (event.pointerId !== from?.id) return;
    const across = event.clientX - from.startX;
    if (event.type === 'pointerup' && Math.abs(across) > 60 && Math.abs(across) > 2 * Math.abs(event.clientY - from.startY)) {
      swiped(across < 0 ? 1 : -1);
    }
    from = null;
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}

// On the cube a finger turns it. Once the real cube does that, a swipe there switches too.
dragging($('stage'), (dx, dy) => {
  if (session || (!dx && !dy)) return;
  stage.leaveReference();
  const spin = new Quaternion().setFromAxisAngle(SCREEN_UP, dx * PER_POINT)
    .multiply(new Quaternion().setFromAxisAngle(SCREEN_RIGHT, dy * PER_POINT));
  hold(spin.multiply(stage.cube.angle).normalize());
}, (step) => { if (session) stage.step(step); });
dragging(document.querySelector('main')!, () => {}, (step) => stage.step(step));

connectButton.addEventListener('click', async () => {
  if (session) { orientation.recentre(); hold(orientation.current()); return; }
  connectButton.disabled = true;
  show('note', 'Hold it white up, green in front.');
  orientation = new Orientation();
  let problem = '';
  try {
    session = await connectCube({
      state: (state) => {
        // During a test the cube catches up when it's over.
        if (tests.running) { stage.cube.state = state; return; }
        stage.leaveReference();
        stage.change({ state });
      },
      move: (move) => { if (tests.running) stage.cube.state = move.state; else stage.turn(parseTurn(move.turn), move.state); },
      gyro: (reading) => {
        const angle = orientation.update(reading);
        if (!stage.matching && !tests.running) hold(angle);
      },
      battery() {},
      info() {},
      closed() { session = null; update(); show('note', 'Cube disconnected.'); },
    }, simulator);
    keepScreenOn();
    if (simulator) sway(simulator);
  } catch (error) {
    console.error(error);
    problem = error instanceof CubeError ? error.message : `Couldn’t connect: ${(error as Error).message}`;
  }
  show('note', problem);
  update();
});

/** The pretend cube sways, so the tilt can be checked without a real one. */
function sway(pretend: SimulatedCube): void {
  setInterval(() => {
    const angle = Math.sin(performance.now() / 900) * 0.3;
    pretend.tilt({ w: Math.cos(angle), x: 0, y: 0, z: Math.sin(angle) });
  }, 50);
}

// --- Measuring --------------------------------------------------------------------------------

let readAt = 0;
function frame(time: number): void {
  requestAnimationFrame(frame);
  meter.tick(time);
  if (time - readAt < 500 || tests.running) return;
  readAt = time;
  const { loaded } = stage;
  const pace = loaded?.native ? { fps: 0, worst: 0, ...loaded.entry.stats() } : meter.read();
  show('readout', loaded && pace?.fps && stage.chosen !== 'blender'
    ? `${pace.fps.toFixed(0)} a second · longest ${pace.worst.toFixed(0)} ms · ${sizeOf(loaded)}` : '');
}
requestAnimationFrame(frame);

$('test').addEventListener('click', () => void tests.run([stage.live]));
$('test-all').addEventListener('click', () => {
  // Starting with the one on screen makes it easy to run them in another order and compare.
  const finished = ENTRY_NAMES.filter((name) => isAvailable(name) && isBuilt(name));
  const first = Math.max(0, finished.indexOf(stage.live));
  void tests.run(finished.length ? [...finished.slice(first), ...finished.slice(0, first)] : [stage.live]);
});

// The installed app has no browser bars to go back with. The main page needs the cube to be free again.
const back = $('back');
back.hidden = !Capacitor.isNativePlatform();
back.addEventListener('click', async () => {
  tests.running?.abort();
  await session?.close();
  location.href = '../index.html#settings';
});

addEventListener('resize', () => stage.resize());
void stage.choose((ENTRY_NAMES.find((name) => name === options.get('entry')?.toUpperCase() && isAvailable(name))) ?? 'A');
