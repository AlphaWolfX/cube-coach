import { BleClient, type BleService, type ScanResult } from '@capacitor-community/bluetooth-le';
import {
  type AskAddress, CUBE_SERVICES, CubeError, type CubeTransport,
  addressFromAdvert, isCubeName, isGanCompany, normaliseAddress, rememberedAddress,
} from './transport';

const SCAN_SECONDS = 15;
/** How long to wait for a broadcast that includes the address, once the cube has been seen. */
const ADDRESS_SECONDS = 3;

/** The iPhone app's own Bluetooth. No picker: it takes the first cube that is awake. */
export async function openNativeCube(askAddress: AskAddress): Promise<CubeTransport> {
  await BleClient.initialize();
  // Otherwise the search would only find nothing.
  if (!await BleClient.isEnabled()) throw new CubeError('Turn on Bluetooth, then connect.');
  const found = await findCube();
  const name = found.localName ?? found.device.name ?? 'GAN cube';
  const address = addressOf(found) ?? rememberedAddress.get(name) ?? normaliseAddress(await askAddress(name) ?? '');
  if (!address) throw new CubeError('The cube’s address is needed to read its data.');

  const id = found.device.deviceId;
  let onClosed = () => {};
  await BleClient.connect(id, () => onClosed());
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
