import './styles.css';
import { Capacitor } from '@capacitor/core';
import { openNativeCube } from './bluetooth/native';
import { CubeSession } from './bluetooth/session';
import { SimulatedCube } from './bluetooth/simulated';
import { CubeError, type CubeTransport, normaliseAddress } from './bluetooth/transport';
import { openWebCube, webBluetoothAvailable } from './bluetooth/web';
import { Orientation } from './cube/orientation';
import { type Face, isSolved, parseTurn } from './cube/state';
import { CubeView } from './cube/view';

const COLOUR_NAMES: Record<Face, string> = {
  U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue',
};

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, text: string | number) => { $(id).textContent = String(text); };

const connectButton = $<HTMLButtonElement>('connect');
const view = new CubeView($('cube'));
const simulator = new URLSearchParams(location.search).has('simulate') ? new SimulatedCube() : null;

let session: CubeSession | null = null;
let orientation = new Orientation();
let turns: string[] = [];
let counts = { read: 0, recovered: 0, corrections: 0, gyro: 0 };

connectButton.addEventListener('click', () => void (session ? session.close() : connect()));
$('recentre').addEventListener('click', () => { orientation.recentre(); showHold(); });
$('solved').addEventListener('click', () => {
  session?.markSolved().catch(() => show('status', 'That didn’t reach the cube. Try again.'));
});

setInterval(() => {
  if (session) show('gyro', counts.gyro || 'none');
  counts.gyro = 0;
}, 1000);

if (simulator) addSimulatorButtons(simulator);
else if (!Capacitor.isNativePlatform() && !webBluetoothAvailable()) {
  show('status', 'This browser can’t use Bluetooth. On iPhone, open this page in Bluefy.');
  connectButton.disabled = true;
}

async function connect(): Promise<void> {
  connectButton.disabled = true;
  show('status', 'Looking for your cube…');
  reset();
  try {
    session = await CubeSession.open(await openTransport(), {
      state(state, reason) {
        view.show(state);
        show('is-solved', isSolved(state) ? 'yes' : 'no');
        if (reason === 'corrected') show('corrections', ++counts.corrections);
      },
      move({ turn, state, cubeTime }) {
        view.turn(parseTurn(turn));
        turns = [...turns, turn].slice(-12);
        show('turns', turns.join(' '));
        show('count', ++counts.read);
        show('is-solved', isSolved(state) ? 'yes' : 'no');
        if (cubeTime === null) show('recovered', ++counts.recovered);
      },
      gyro(quaternion) {
        counts.gyro++;
        orientation.update(quaternion);
        showHold();
      },
      battery: (percent) => show('battery', `${percent}%`),
      info: ({ model, firmware }) => show('model', [model, firmware && `firmware ${firmware}`].filter(Boolean).join(', ')),
      closed() {
        session = null;
        setConnected(false);
        show('status', 'Cube disconnected. Turn a side to wake it, then connect again.');
      },
    });
    setConnected(true);
    show('status', `Connected to ${session.name}`);
  } catch (error) {
    console.error(error);
    setConnected(false);
    show('status', error instanceof CubeError ? error.message : `Couldn’t connect: ${(error as Error).message}`);
  }
}

function openTransport(): Promise<CubeTransport> {
  if (simulator) return Promise.resolve(simulator);
  return Capacitor.isNativePlatform() ? openNativeCube(askAddress) : openWebCube(askAddress);
}

function setConnected(connected: boolean): void {
  connectButton.disabled = false;
  connectButton.textContent = connected ? 'Disconnect' : 'Connect cube';
  $<HTMLButtonElement>('recentre').disabled = !connected;
  $<HTMLButtonElement>('solved').disabled = !connected;
}

function reset(): void {
  orientation = new Orientation();
  turns = [];
  counts = { read: 0, recovered: 0, corrections: 0, gyro: 0 };
  for (const id of ['count', 'recovered', 'corrections']) show(id, 0);
  for (const id of ['turns', 'grip', 'gyro', 'battery', 'model']) show(id, '–');
}

function showHold(): void {
  view.hold(orientation.current());
  const { up, front } = orientation.grip();
  show('grip', `${COLOUR_NAMES[up]} up, ${COLOUR_NAMES[front]} front`);
}

function askAddress(): Promise<string | null> {
  const dialog = $<HTMLDialogElement>('address-dialog');
  const input = $<HTMLInputElement>('address');
  show('address-error', '');
  $('address-save').onclick = (event) => {
    if (normaliseAddress(input.value)) return;
    event.preventDefault();
    show('address-error', 'That should be 12 letters and digits, like AB:12:34:56:78:9A.');
  };
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'save' ? input.value : null), { once: true });
  });
}

function addSimulatorButtons(cube: SimulatedCube): void {
  const pad = $('simulator');
  pad.hidden = false;
  for (const turn of ['U', "U'", 'R', "R'", 'F', "F'", 'D', "D'", 'L', "L'", 'B', "B'"]) {
    pad.append(button(turn, () => cube.turn(turn)));
  }
  let angle = 0;
  pad.append(button('Tilt', () => {
    angle += Math.PI / 4;
    cube.tilt({ w: Math.cos(angle / 2), x: 0, y: 0, z: Math.sin(angle / 2) });
  }));
  pad.append(button('Lose next turn', () => { cube.dropNext = 1; }));
  cube.tilt({ w: 1, x: 0, y: 0, z: 0 });
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.textContent = text;
  element.addEventListener('click', onClick);
  return element;
}
