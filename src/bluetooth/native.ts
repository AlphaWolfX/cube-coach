import { BleClient, type BleService, type ScanResult } from '@capacitor-community/bluetooth-le';
import {
  type AskAddress, CUBE_SERVICES, CubeError, type CubeTransport,
  addressFromAdvert, isCubeName, isGanCompany, knownCube, normaliseAddress, rememberedAddress,
} from './transport';

const SCAN_SECONDS = 15;
/** How long to wait for a broadcast that includes the address, once the cube has been seen. */
const ADDRESS_SECONDS = 3;
/** How long to wait for the cube from last time. It answers as soon as a side is turned. */
const KNOWN_SECONDS = 30;

/** The iPhone app's own Bluetooth. No picker: it takes the first cube that is awake. */
export async function openNativeCube(askAddress: AskAddress): Promise<CubeTransport> {
  await start();
  const found = await findCube();
  const name = found.localName ?? found.device.name ?? 'GAN cube';
  const address = addressOf(found) ?? rememberedAddress.get(name) ?? normaliseAddress(await askAddress(name) ?? '');
  if (!address) throw new CubeError('The cube’s address is needed to read its data.');

  const id = found.device.deviceId;
  const cube = await connect(id, name, address);
  knownCube.set({ id, name });
  return cube;
}

/** Waits for the cube from last time, without searching or asking anything. Null if there's none to wait for. */
export function openKnownCube(): Promise<CubeTransport> | null {
  const known = knownCube.get();
  const address = known && rememberedAddress.get(known.name);
  if (!known || !address) return null;
  return (async () => {
    await start();
    // The phone only connects to what it was asked about since the app opened.
    await BleClient.getDevices([known.id]);
    return connect(known.id, known.name, address, { timeout: KNOWN_SECONDS * 1_000 });
  })();
}

async function start(): Promise<void> {
  await BleClient.initialize();
  // Otherwise a search would only find nothing.
  if (!await BleClient.isEnabled()) throw new CubeError('Turn on Bluetooth, then connect.');
}

async function connect(id: string, name: string, address: string, ...options: { timeout: number }[]): Promise<CubeTransport> {
  let onClosed = () => {};
  await BleClient.connect(id, () => onClosed(), ...options);
  try {
    const { spec, withResponse } = pickService(await BleClient.getServices(id));
    return {
      name,
      address,
      generation: spec.generation,
      async listen(onPacket, closed) {
        onClosed = closed;
        await BleClient.startNotifications(id, spec.service, spec.state, (view) =>
          onPacket(new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength))));
      },
      write(packet) {
        const data = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
        return withResponse
          ? BleClient.write(id, spec.service, spec.command, data)
          : BleClient.writeWithoutResponse(id, spec.service, spec.command, data);
      },
      close: () => BleClient.disconnect(id),
      reopen: () => connect(id, name, address),
    };
  } catch (error) {
    await BleClient.disconnect(id).catch(() => {});
    throw error;
  }
}

function findCube(): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    let done = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const finish = async (end: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(giveUp);
      clearTimeout(settle);
      await BleClient.stopLEScan().catch(() => {});
      end();
    };
    const giveUp = setTimeout(
      () => finish(() => reject(new CubeError('No cube found. Turn a side to wake it, then try again.'))),
      SCAN_SECONDS * 1000,
    );
    // Duplicates matter: iPhone often reports a cube first without its name or its address.
    BleClient.requestLEScan({ allowDuplicates: true }, (result) => {
      if (done || !isCubeName(result.localName ?? result.device.name)) return;
      if (addressOf(result)) void finish(() => resolve(result));
      else settle ??= setTimeout(() => finish(() => resolve(result)), ADDRESS_SECONDS * 1000);
    }).catch((error) => finish(() => reject(error)));
  });
}

function addressOf(result: ScanResult): string | null {
  for (const [company, view] of Object.entries(result.manufacturerData ?? {})) {
    if (isGanCompany(Number(company))) {
      return addressFromAdvert(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    }
  }
  return null;
}

function pickService(services: BleService[]) {
  for (const spec of CUBE_SERVICES) {
    const service = services.find((s) => s.uuid.toLowerCase() === spec.service);
    if (!service) continue;
    const command = service.characteristics.find((c) => c.uuid.toLowerCase() === spec.command);
    return { spec, withResponse: command?.properties.write ?? true };
  }
  throw new CubeError('This cube uses a Bluetooth protocol the app doesn’t know yet.');
}
