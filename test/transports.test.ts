import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressFromAdvert, normaliseAddress } from '../src/bluetooth/transport';
import { fromManufacturerData, openWebCube } from '../src/bluetooth/web';

const ble = vi.hoisted(() => ({
  initialize: vi.fn(async () => {}), isEnabled: vi.fn(async () => true), requestLEScan: vi.fn(), stopLEScan: vi.fn(async () => {}),
  connect: vi.fn(async () => {}), disconnect: vi.fn(async () => {}), getServices: vi.fn(),
  startNotifications: vi.fn(async () => {}), write: vi.fn(async () => {}), writeWithoutResponse: vi.fn(async () => {}),
}));
vi.mock('@capacitor-community/bluetooth-le', () => ({ BleClient: ble }));
const { openNativeCube } = await import('../src/bluetooth/native');

const GEN4 = '00000010-0000-fff7-fff6-fff5fff4fff0';
const COMMAND = '0000fff5-0000-1000-8000-00805f9b34fb';
const STATE = '0000fff6-0000-1000-8000-00805f9b34fb';
/** Nine bytes after the company id; the last six are AB:12:34:56:78:9A backwards. */
const ADVERT = [0x01, 0x02, 0x03, 0x9a, 0x78, 0x56, 0x34, 0x12, 0xab];
const view = (bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
const noQuestion = async () => { throw new Error('should not ask'); };

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('cube address', () => {
  it('is read from the broadcast, in the Chrome and the Bluefy form', () => {
    expect(addressFromAdvert(Uint8Array.from(ADVERT))).toBe('AB:12:34:56:78:9A');
    expect(fromManufacturerData(new Map([[0x0a01, view([...ADVERT, 9, 9])]]) as never)).toBe('AB:12:34:56:78:9A');
    expect(fromManufacturerData(view([0x01, 0x0a, ...ADVERT, 9, 9]))).toBe('AB:12:34:56:78:9A');
    expect(fromManufacturerData(new Map([[0x004c, view(ADVERT)]]) as never)).toBeNull();
  });

  it('accepts the ways people type it and rejects the rest', () => {
    expect(normaliseAddress(' ab-12-34-56-78-9a ')).toBe('AB:12:34:56:78:9A');
    expect(normaliseAddress('AB12345678')).toBeNull();
    // Copied together with what's around it, letters of which could be part of an address too.
    for (const text of ['MAC: AB:12:34:56:78:9A', 'GAN16_9A (AB:12:34:56:78:9A)', 'address ab123456789a.', 'AB 12 34 56 78 9A\n', 'AB–12–34–56–78–9A']) {
      expect(normaliseAddress(text)).toBe('AB:12:34:56:78:9A');
    }
    for (const text of ['', 'AB:12:34:56:78:9A:BC', 'AB:12:34:56:78:9G', 'feed a bad cafe bee', '0F9E8D7C-1234-5678-9ABC-0123456789AB', 'https://example.com/ab123456789']) {
      expect(normaliseAddress(text)).toBeNull();
    }
  });
});

describe('the iPhone app', () => {
  it('says when Bluetooth is off, instead of searching for nothing', async () => {
    ble.isEnabled.mockResolvedValueOnce(false);
    await expect(openNativeCube(noQuestion)).rejects.toThrow('Turn on Bluetooth');
    expect(ble.requestLEScan).not.toHaveBeenCalled();
  });
});

describe('Bluefy and Chrome', () => {
  it('connects, reads the address and passes packets both ways', async () => {
    const state = Object.assign(new EventTarget(), { value: undefined as DataView | undefined, startNotifications: vi.fn(async () => {}) });
    const command = { writeValue: vi.fn(async () => {}) };
    const server = {
      getPrimaryServices: async () => [{
        uuid: GEN4.toUpperCase(),
        getCharacteristic: async (id: string) => ({ [COMMAND]: command, [STATE]: state })[id],
      }],
      disconnect: vi.fn(),
    };
    const device = Object.assign(new EventTarget(), {
      name: 'GAN16ui_1234',
      gatt: { connect: async () => server },
      watchAdvertisements: async () => {
        device.dispatchEvent(Object.assign(new Event('advertisementreceived'), { manufacturerData: view([1, 10, ...ADVERT]) }));
      },
    });
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => device } });

    const cube = await openWebCube(noQuestion);
    expect(cube).toMatchObject({ name: 'GAN16ui_1234', address: 'AB:12:34:56:78:9A', generation: 4 });

    const packets: number[][] = [];
    const closed = vi.fn();
    await cube.listen((p) => packets.push([...p]), closed);
    state.value = new DataView(Uint8Array.from([0, 7, 8, 9]).buffer, 1);
    state.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(packets).toEqual([[7, 8, 9]]);
    await cube.write(Uint8Array.of(1, 2));
    expect(command.writeValue).toHaveBeenCalledWith(Uint8Array.of(1, 2));
    device.dispatchEvent(new Event('gattserverdisconnected'));
    expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe('a computer', () => {
  const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36';
  const nothingChosen = () => vi.fn(async (_: RequestDeviceOptions) => { throw new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'); });

  it('says to free the cube from the phone, and next time lists what has no name too', async () => {
    const requestDevice = nothingChosen();
    vi.stubGlobal('navigator', { userAgent: WINDOWS, bluetooth: { requestDevice } });
    for (let i = 0; i < 4; i++) await expect(openWebCube(noQuestion)).rejects.toThrow('on your phone');
    const [first, second, third, fourth] = requestDevice.mock.calls.map(([options]) => options);
    expect(first).toHaveProperty('filters');
    expect(second).toMatchObject({ acceptAllDevices: true, optionalServices: expect.arrayContaining([GEN4]) });
    expect(second).not.toHaveProperty('filters');
    expect(third).toEqual(first);
    expect(fourth).toEqual(second);
  });

  it('says so when it has no Bluetooth for the cube, without opening an empty list', async () => {
    const requestDevice = nothingChosen();
    vi.stubGlobal('navigator', { userAgent: WINDOWS, bluetooth: { requestDevice, getAvailability: async () => false } });
    await expect(openWebCube(noQuestion)).rejects.toThrow('This computer’s Bluetooth');
    expect(requestDevice).not.toHaveBeenCalled();
  });

  it('is not what an iPhone is told', async () => {
    const requestDevice = nothingChosen();
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Bluefy', bluetooth: { requestDevice } });
    for (let i = 0; i < 2; i++) await expect(openWebCube(noQuestion)).rejects.toThrow('turn a side to wake it');
    expect(requestDevice.mock.calls.every(([options]) => 'filters' in options)).toBe(true);
  });

  it('says so when something else was chosen from the wider list, without asking for its address, and shows that list again', async () => {
    const choose = nothingChosen();
    vi.stubGlobal('navigator', { userAgent: WINDOWS, bluetooth: { requestDevice: choose } });
    // Whatever came before, until the wider list comes up.
    do await openWebCube(noQuestion).catch(() => {}); while (!('filters' in choose.mock.lastCall![0]));
    const disconnect = vi.fn();
    const nothing = async () => { throw new DOMException('No Services found in device.', 'NotFoundError'); };
    const headphones = Object.assign(new EventTarget(), { name: 'Headphones', gatt: { connect: async () => ({ getPrimaryServices: nothing, disconnect }) } });
    const pick = vi.fn(async (_: RequestDeviceOptions) => headphones);
    vi.stubGlobal('navigator', { userAgent: WINDOWS, bluetooth: { requestDevice: pick } });
    for (let i = 0; i < 2; i++) await expect(openWebCube(noQuestion)).rejects.toThrow('isn’t a GAN cube');
    expect(pick.mock.calls.every(([options]) => 'acceptAllDevices' in options)).toBe(true);
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('asks for the address when the browser keeps it, and refuses nonsense', async () => {
    const device = Object.assign(new EventTarget(), { name: 'GAN16ui_1234' });
    vi.stubGlobal('navigator', { userAgent: WINDOWS, bluetooth: { requestDevice: async () => device } });
    const ask = vi.fn(async () => 'not one');
    await expect(openWebCube(ask)).rejects.toThrow('address is needed');
    expect(ask).toHaveBeenCalledWith('GAN16ui_1234');
  });
});

describe('the iPhone app', () => {
  const scanFinds = (...results: object[]) =>
    ble.requestLEScan.mockImplementation(async (_: object, found: (r: object) => void) => { results.forEach(found); });

  it('picks the cube out of other devices and connects', async () => {
    scanFinds(
      { device: { deviceId: 'tv', name: 'Living room TV' } },
      { device: { deviceId: 'cube' }, localName: 'GAN16ui_1234', manufacturerData: { 2561: view(ADVERT) } },
    );
    ble.getServices.mockResolvedValue([{
      uuid: GEN4, characteristics: [{ uuid: COMMAND, properties: { write: false } }, { uuid: STATE, properties: {} }],
    }]);
    const cube = await openNativeCube(noQuestion);
    expect(cube).toMatchObject({ name: 'GAN16ui_1234', address: 'AB:12:34:56:78:9A', generation: 4 });
    expect(ble.stopLEScan).toHaveBeenCalledTimes(1);
    expect(ble.connect).toHaveBeenCalledWith('cube', expect.any(Function));
    await cube.write(Uint8Array.of(1, 2));
    expect(ble.writeWithoutResponse).toHaveBeenCalledWith('cube', GEN4, COMMAND, expect.any(DataView));
  });

  it('waits for a broadcast that includes the address', async () => {
    scanFinds(
      { device: { deviceId: 'cube', name: 'GAN16ui_1234' } },
      { device: { deviceId: 'cube', name: 'GAN16ui_1234' }, manufacturerData: { 2561: view(ADVERT) } },
    );
    ble.getServices.mockResolvedValue([{ uuid: GEN4, characteristics: [] }]);
    expect((await openNativeCube(noQuestion)).address).toBe('AB:12:34:56:78:9A');
  });

  it('asks for the address if the cube never broadcasts it', async () => {
    vi.useFakeTimers();
    scanFinds({ device: { deviceId: 'cube', name: 'GAN16ui_1234' } });
    ble.getServices.mockResolvedValue([{ uuid: GEN4, characteristics: [] }]);
    const opening = openNativeCube(async () => 'ab123456789a');
    await vi.advanceTimersByTimeAsync(4_000);
    expect((await opening).address).toBe('AB:12:34:56:78:9A');
    vi.useRealTimers();
  });

  it('says so when no cube is awake', async () => {
    vi.useFakeTimers();
    scanFinds({ device: { deviceId: 'tv', name: 'Living room TV' } });
    const failure = expect(openNativeCube(noQuestion)).rejects.toThrow('No cube found');
    await vi.advanceTimersByTimeAsync(16_000);
    await failure;
    vi.useRealTimers();
  });

  it('lets go of a device that speaks another protocol', async () => {
    scanFinds({ device: { deviceId: 'cube', name: 'GAN-new' }, manufacturerData: { 2561: view(ADVERT) } });
    ble.getServices.mockResolvedValue([{ uuid: 'something-else', characteristics: [] }]);
    await expect(openNativeCube(noQuestion)).rejects.toThrow('doesn’t know yet');
    expect(ble.disconnect).toHaveBeenCalledWith('cube');
  });
});
