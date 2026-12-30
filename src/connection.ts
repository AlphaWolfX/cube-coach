import { Capacitor } from '@capacitor/core';
import { openNativeCube } from './bluetooth/native';
import { type CubeMove, CubeSession } from './bluetooth/session';
import type { SimulatedCube } from './bluetooth/simulated';
import { CubeError, type CubeTransport, normaliseAddress } from './bluetooth/transport';
import { openWebCube, webBluetoothAvailable } from './bluetooth/web';
import { Orientation } from './cube/orientation';
import { type Face, isSolved, parseTurn } from './cube/state';
import { CubeView } from './cube/view';
import { $, show } from './pages/dom';
import type { Quat } from './solve/tilt';

const COLOUR_NAMES: Record<Face, string> = {
  U: 'white', R: 'red', F: 'green', D: 'yellow', L: 'orange', B: 'blue',
};

export interface CubeListener {
  cubeState(state: string, cube: string): void;
  cubeTurn(move: CubeMove): void;
  cubeTilt(q: Quat): void;
  cubeGone(): void;
}

/** Connects the cube, keeps the 3D cube and its readouts current, and passes everything on. */
export function setUpConnection(listener: CubeListener, simulator: SimulatedCube | null): void {
  const connectButton = $<HTMLButtonElement>('connect');
  const view = new CubeView($('cube'));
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

  if (!simulator && !Capacitor.isNativePlatform() && !webBluetoothAvailable()) {
    show('status', 'This browser can’t use Bluetooth. On iPhone, open this page in Bluefy.');
    connectButton.disabled = true;
  }

  async function connect(): Promise<void> {
    connectButton.disabled = true;
    show('status', 'Looking for your cube…');
    reset();
    try {
      const transport = await openTransport();
      session = await CubeSession.open(transport, {
        state(state, reason) {
          view.show(state);
          show('is-solved', isSolved(state) ? 'yes' : 'no');
          if (reason === 'corrected') show('corrections', ++counts.corrections);
          listener.cubeState(state, transport.name);
        },
        move(move) {
          view.turn(parseTurn(move.turn));
          turns = [...turns, move.turn].slice(-12);
          show('turns', turns.join(' '));
          show('count', ++counts.read);
          show('is-solved', isSolved(move.state) ? 'yes' : 'no');
          if (move.cubeTime === null) show('recovered', ++counts.recovered);
          listener.cubeTurn(move);
        },
        gyro(quaternion) {
          counts.gyro++;
          listener.cubeTilt(orientation.update(quaternion));
          showHold();
        },
        battery: (percent) => show('battery', `${percent}%`),
        info: ({ model, firmware }) => show('model', [model, firmware && `firmware ${firmware}`].filter(Boolean).join(', ')),
        closed() {
          session = null;
          setConnected(false);
          show('status', 'Cube disconnected. Turn a side to wake it, then connect again.');
          listener.cubeGone();
        },
      });
      setConnected(true);
      show('status', `Connected to ${session.name}`);
      keepScreenOn();
    } catch (error) {
      console.error(error);
      setConnected(false);
      show('status', error instanceof CubeError ? error.message : `Couldn’t connect: ${(error as Error).message}`);
      listener.cubeGone();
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

  /** Solving doesn't touch the screen, so the phone would otherwise lock. Not every browser allows this. */
  function keepScreenOn(): void {
    const ask = () => { if (session && !document.hidden) navigator.wakeLock?.request('screen').catch(() => {}); };
    ask();
    document.onvisibilitychange = ask;
  }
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
