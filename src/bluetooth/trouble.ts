import { CubeError } from './transport';

const WAKE = 'Turn a side to wake the cube, then connect.';

/** What each kind of failure means to the person holding the cube. The first that fits wins. */
const MEANINGS: readonly (readonly [RegExp, string])[] = [
  [/permission denied|unauthori[sz]ed|notallowed/i, 'Allow Bluetooth for this app in the phone’s settings, then connect.'],
  [/unsupported/i, 'This device has no Bluetooth the cube can use.'],
  [/not enabled|powered off|adapter not available|bluetooth is off|turned off/i, 'Turn on Bluetooth, then connect.'],
  [/timeout|timed out|failed to connect|connection (failed|attempt)|networkerror|gatt|disconnected|out of range/i, WAKE],
];

/** Says in plain words what went wrong while connecting, and what to do about it. */
export function explain(error: unknown): string {
  if (error instanceof CubeError) return error.message;
  const { name = '', message = String(error) } = (error ?? {}) as Partial<Error>;
  return MEANINGS.find(([sign]) => sign.test(`${name} ${message}`))?.[1] ?? `Couldn’t connect: ${message}`;
}
