import { Capacitor } from '@capacitor/core';
import { openNativeCube } from '../bluetooth/native';
import { CubeSession, type SessionEvents } from '../bluetooth/session';
import type { SimulatedCube } from '../bluetooth/simulated';
import { openWebCube, webBluetoothAvailable } from '../bluetooth/web';
import { $ } from '../pages/dom';

export const canConnect = (): boolean => Capacitor.isNativePlatform() || webBluetoothAvailable();

/**
 * Opens the cube the way src/connection.ts does. It doesn't use `setUpConnection` itself, because
 * that also draws a second cube, which would spoil the measurements here.
 */
export async function connectCube(events: SessionEvents, simulator: SimulatedCube | null): Promise<CubeSession> {
  const transport = simulator
    ?? await (Capacitor.isNativePlatform() ? openNativeCube(askAddress) : openWebCube(askAddress));
  return CubeSession.open(transport, events);
}

function askAddress(): Promise<string | null> {
  const dialog = $<HTMLDialogElement>('address-dialog');
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () =>
      resolve(dialog.returnValue === 'save' ? $<HTMLInputElement>('address').value : null), { once: true });
  });
}

/** Turning a cube doesn't touch the screen, so the phone would lock. Not every browser allows this. */
export function keepScreenOn(): void {
  if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {});
}
