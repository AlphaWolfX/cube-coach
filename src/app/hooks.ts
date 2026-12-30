import { type ReadonlySignal, computed, effect } from '@preact/signals';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import { heldText } from '../cube/hold';
import { parseTurn } from '../cube/state';
import { PageContext, type StripTurn } from '../ui';
import type { Highlight } from '../view3d';
import { useApp, useRouter } from './context';
import type { CubeListener } from './link';
import type { BorrowedPicture } from './picture';

/** Whether this page is the one being looked at, and not under another. */
export function useActive(): ReadonlySignal<boolean> {
  const router = useRouter();
  const id = useContext(PageContext);
  return useMemo(() => computed(() => router.current.value.id === id), [router, id]);
}

/** Names turns the way the cube is held right now, or the way it was asked for while that isn't known. */
export function useHeld(): (cubeTurns: string) => string {
  const { link } = useApp();
  const hold = link.hold.value ?? link.asked.value;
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

/**
 * Shows the next turn on the real cube while this page is the one being looked at. `read` uses signals, and is
 * asked again when they change. `wait` puts it off by that many milliseconds.
 */
export function useNextTurn(read: () => { turn?: Pick<StripTurn, 'text' | 'wrong' | 'whole'>; wait?: number }): void {
  const { live } = useApp().picture;
  const active = useActive().value;
  useEffect(() => {
    if (!active) return;
    const stop = effect(() => {
      const { turn, wait = 0 } = read();
      const show = () => live.next(turn ? parseTurn(turn.text) : null, turn?.wrong);
      if (!wait) return show();
      live.next(null);
      const timer = setTimeout(show, wait);
      return () => clearTimeout(timer);
    });
    return () => { stop(); live.next(null); };
  }, [active, live]);
}

/** Turns everything but these pieces of the real cube black, and looks from where they show, while this page is the one being looked at. */
export function useHighlight(highlight: Highlight | null): void {
  const { live } = useApp().picture;
  const active = useActive().value;
  useEffect(() => {
    if (!active || !highlight) return;
    live.highlight(highlight);
    live.lookAt(highlight.pieces ?? null, highlight.colour);
    return () => { live.highlight(null); live.lookAt(null); };
  }, [active, live, JSON.stringify(highlight)]);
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

/** Listening for "help" and "hint". The microphone is only asked for in the tap that turns it on, never in the middle of a solve. */
export function useListening(): { on: boolean; problem: string; set: (on: boolean) => Promise<void> } {
  const { settings, cues } = useApp();
  const [problem, setProblem] = useState('');
  const set = async (on: boolean) => {
    setProblem('');
    // Everything else may be changed while they're being asked.
    const may = on && await cues.askToListen();
    settings.cues.value = { ...settings.cues.peek(), listen: may };
    if (on && !may) setProblem('No microphone here. The buttons do the same.');
  };
  return { on: settings.cues.value.listen, problem, set };
}
