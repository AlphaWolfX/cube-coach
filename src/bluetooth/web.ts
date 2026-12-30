import { GAN_CIC_LIST } from './gan/definitions';
import {
  type AskAddress, CUBE_NAME_PREFIXES, CUBE_SERVICES, CubeError, type CubeTransport,
  addressFromAdvert, isGanCompany, normaliseAddress, rememberedAddress,
} from './transport';

/** Web Bluetooth: Bluefy on iPhone, Chrome or Edge elsewhere. */
export const webBluetoothAvailable = (): boolean => typeof navigator !== 'undefined' && !!navigator.bluetooth;

export async function openWebCube(askAddress: AskAddress): Promise<CubeTransport> {
  let device: BluetoothDevice;
  try {
    device = await navigator.bluetooth.requestDevice({
      filters: CUBE_NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
      optionalServices: CUBE_SERVICES.map((s) => s.service),
      optionalManufacturerData: GAN_CIC_LIST,
    });
  } catch (error) {
    // The same name is used when the computer's Bluetooth is off.
    if (error instanceof DOMException && error.name === 'NotFoundError' && !/adapter/i.test(error.message)) {
      throw new CubeError('No cube chosen. If it wasn’t listed, turn a side to wake it.');
    }
    throw error;
  }

  const name = device.name ?? 'GAN cube';
  const address = rememberedAddress.get(name)
    ?? await readAddress(device)
    ?? normaliseAddress(await askAddress(name) ?? '');
  if (!address) throw new CubeError('The cube’s address is needed to read its data.');

  return connect(device, name, address);
}

async function connect(device: BluetoothDevice, name: string, address: string): Promise<CubeTransport> {
  const server = await device.gatt!.connect();
  try {
    const found = (await server.getPrimaryServices())
      .map((service) => ({ service, spec: CUBE_SERVICES.find((s) => s.service === service.uuid.toLowerCase()) }))
      .find((s) => s.spec);
    if (!found) throw new CubeError('This cube uses a Bluetooth protocol the app doesn’t know yet.');
    const command = await found.service.getCharacteristic(found.spec!.command);
    const state = await found.service.getCharacteristic(found.spec!.state);

    return {
      name,
      address,
      generation: found.spec!.generation,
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
