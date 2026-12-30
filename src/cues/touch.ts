import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/** Few on purpose: during a solve the phone lies on a table, where vibrating only rattles. */
const FELT: Record<string, (() => Promise<void>) | undefined> = {
  tap: () => Haptics.impact({ style: ImpactStyle.Light }),
  solved: () => Haptics.impact({ style: ImpactStyle.Medium }),
  best: () => Haptics.notification({ type: NotificationType.Success }),
};

/**
 * Vibrates in the installed app. iPhone browsers can't: they have no vibration,
 * and the switch-checkbox trick needs a finger on the screen, never a cube.
 */
export function vibrate(cue: string): void {
  if (Capacitor.isNativePlatform()) FELT[cue]?.().catch(() => {});
}
