import { isPhone } from './device';
import { GAN_CIC_LIST } from './gan/definitions';
import {
  type AskAddress, CUBE_NAME_PREFIXES, CUBE_SERVICES, CubeError, type CubeTransport,
  addressFromAdvert, isCubeName, isGanCompany, normaliseAddress, rememberedAddress,
} from './transport';

/** Web Bluetooth: Bluefy on iPhone, Chrome or Edge elsewhere. */
export const webBluetoothAvailable = (): boolean => typeof navigator !== 'undefined' && !!navigator.bluetooth;

/**
 * A computer can list a cube without its name, and a search by name would hide it. So once nothing was chosen,
 * the next search shows everything that's near.
 */
let wider = false;

export async function openWebCube(askAddress: AskAddress): Promise<CubeTransport> {
  const computer = !isPhone();
  if (computer && await navigator.bluetooth.getAvailability?.() === false) {
    throw new CubeError('This computer’s Bluetooth is off, missing or too old for the cube.');
  }
  let device: BluetoothDevice;
  try {
    device = await navigator.bluetooth.requestDevice({
      ...(wider ? { acceptAllDevices: true } : { filters: CUBE_NAME_PREFIXES.map((namePrefix) => ({ namePrefix })) }),
      optionalServices: CUBE_SERVICES.map((s) => s.service),
      optionalManufacturerData: GAN_CIC_LIST,
    });
  } catch (error) {
    // The same name is used when the computer's Bluetooth is off.
    if (error instanceof DOMException && error.name === 'NotFoundError' && !/adapter/i.test(error.message)) {
      wider = computer && !wider;
      // The cube only talks to one device at a time, and a phone that has it keeps it.
      throw new CubeError(computer ? 'No cube chosen. If it wasn’t listed, close every cube app on your phone, turn a side and connect again.'
        : 'No cube chosen. If it wasn’t listed, turn a side to wake it.');
    }
    throw error;
  }

  const name = device.name ?? 'GAN cube';
  let address = rememberedAddress.get(name) ?? await readAddress(device);
  if (!address) {
    // The wider list has everything in it, and nobody should have to look up the address of their headphones.
    if (!isCubeName(device.name)) (await openCube(device)).server.disconnect();
    address = normaliseAddress(await askAddress(name) ?? '');
  }
  if (!address) throw new CubeError('The cube’s address is needed to read its data.');

  const cube = await connect(device, name, address);
  wider = computer && !isCubeName(device.name);
  return cube;
}

/** Connects, and lets go again of anything that isn't a cube. */
async function openCube(device: BluetoothDevice) {
  const server = await device.gatt!.connect();
  try {
    const services = await server.getPrimaryServices().catch((error: unknown) => {
      // That's how a browser says there's none of those it was asked about.
      if (error instanceof DOMException && error.name === 'NotFoundError') return [];
      throw error;
    });
    for (const service of services) {
      const spec = CUBE_SERVICES.find((s) => s.service === service.uuid.toLowerCase());
      if (spec) return { server, service, spec };
    }
    throw new CubeError(isCubeName(device.name) ? 'This cube uses a Bluetooth protocol the app doesn’t know yet.' : 'That isn’t a GAN cube. Choose another.');
  } catch (error) {
    server.disconnect();
    throw error;
  }
}

async function connect(device: BluetoothDevice, name: string, address: string): Promise<CubeTransport> {
  const { server, service, spec } = await openCube(device);
  try {
    const command = await service.getCharacteristic(spec.command);
    const state = await service.getCharacteristic(spec.state);

    return {
      name,
      address,
      generation: spec.generation,
      async listen(onPacket, onClosed) {
        state.addEventListener('characteristicvaluechanged', () => {
          const view = state.value;
          // Copy: some browsers reuse the buffer for the next packet.
          if (view) onPacket(new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)));
        });
        device.addEventListener('gattserverdisconnected', onClosed, { once: true });
        await state.startNotifications();
      },
      write: (packet) => command.writeValue(packet as Uint8Array<ArrayBuffer>),
      async close() { server.disconnect(); },
      reopen: () => connect(device, name, address),
    };
  } catch (error) {
    server.disconnect();
    throw error;
  }
}

/** Reads the address from the cube's own broadcast, where the browser allows it. */
function readAddress(device: BluetoothDevice): Promise<string | null> {
  if (typeof device.watchAdvertisements !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const abort = new AbortController();
    const finish = (address: string | null) => {
      clearTimeout(timer);
      device.removeEventListener('advertisementreceived', onAdvert as EventListener);
      abort.abort();
      resolve(address);
    };
    const onAdvert = (event: BluetoothAdvertisingEvent) => {
      const address = fromManufacturerData(event.manufacturerData);
      if (address) finish(address);
    };
    const timer = setTimeout(() => finish(null), 10_000);
    device.addEventListener('advertisementreceived', onAdvert as EventListener);
    device.watchAdvertisements({ signal: abort.signal }).catch(() => finish(null));
  });
}

export function fromManufacturerData(data: BluetoothManufacturerData | DataView | undefined): string | null {
  if (!data) return null;
  const bytes = (view: DataView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  // Bluefy hands over the raw data, company identifier included, instead of a map.
  if (data instanceof DataView) return addressFromAdvert(bytes(data).slice(2));
  for (const [company, view] of data as unknown as Iterable<[number, DataView]>) {
    if (isGanCompany(company)) return addressFromAdvert(bytes(view));
  }
  return null;
}
