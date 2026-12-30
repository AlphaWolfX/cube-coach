import { type ReadonlySignal, computed } from '@preact/signals';
import { useContext, useEffect, useMemo } from 'preact/hooks';
import { SCRAMBLE_HOLD, heldText } from '../cube/hold';
import { PageContext } from '../ui';
import { useApp, useRouter } from './context';
import type { CubeListener } from './link';
import type { BorrowedPicture } from './picture';

/** Whether this page is the one being looked at, and not under another. */
export function useActive(): ReadonlySignal<boolean> {
  const router = useRouter();
  const id = useContext(PageContext);
  return useMemo(() => computed(() => router.current.value.id === id), [router, id]);
}

/** Names turns the way the cube is held right now, or as for a scramble while that isn't known. */
export function useHeld(): (cubeTurns: string) => string {
  const hold = useApp().link.hold.value ?? SCRAMBLE_HOLD;
  return (cubeTurns) => heldText(hold, cubeTurns);
}

/** Sends the cube's turns to `listener` while this page is the one being looked at. Keep the listener the same object. */
export function useCube(listener: CubeListener): void {
  const { link } = useApp();
  const active = useActive().value;
  useEffect(() => (active ? link.follow(listener) : undefined), [link, active, listener]);
}

/**
 * Lets this page decide what the 3D cube shows, while it's the one being looked at. `show`
 * gets the cube and may return what to do when it's over; it runs again when `inputs` change.
 */
export function usePicture(show: (picture: BorrowedPicture) => void | (() => void), inputs: readonly unknown[]): void {
  const { picture } = useApp();
  const active = useActive().value;
  useEffect(() => {
    if (!active) return;
    const borrowed = picture.borrow();
    const over = show(borrowed);
    return () => { over?.(); borrowed.release(); };
  }, [active, ...inputs]);
}

/** Hides the tabs and the way back while `on`, so nothing distracts from a solve or drill. */
export function useImmersive(on: boolean): void {
  const router = useRouter();
  const active = useActive().value;
  useEffect(() => {
    if (!on || !active) return;
    router.immersive.value = true;
    return () => { router.immersive.value = false; };
  }, [on, active]);
}
