import { Capacitor } from '@capacitor/core';
import { type ReadonlySignal, computed, effect } from '@preact/signals';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import { heldText } from '../cube/hold';
import { parseTurn } from '../cube/state';
import { PageContext, type StripTurn } from '../ui';
import type { Highlight } from '../view3d';
import { useApp, useRouter } from './context';
import type { CubeListener } from './link';
import type { BorrowedPicture } from './picture';
import { type NextOnCube, OTHER_SIDE_MS, backAsWide, backText, stripAsOne } from './walks';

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

/** A strip of turns named the way the cube is held, with a turn of the middle layer to take back written as the one turn it is. */
export function useStrip<T extends StripTurn>(turns: readonly T[]): T[] {
  const { link } = useApp();
  const hold = link.hold.value ?? link.asked.value;
  const made = link.wide.value;
  // Two layers only once it's sure that it wasn't the first half of a slice, so that the strip doesn't say one thing and then another.
  const isWide = !!turns[0] && !!backAsWide(turns[0], made, true).wide;
  const key = isWide ? `${turns[0].id} ${turns[0].text}` : '';
  const [sure, setSure] = useState('');
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setSure(key), OTHER_SIDE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return stripAsOne(turns.map((turn, i) => ({ ...(i || sure !== key ? turn : backAsWide(turn, made, true)), text: heldText(hold, turn.text), ...(turn.whole && { whole: heldText(hold, turn.whole) }) })), hold);
}

/**
 * The turn to take back, once it's known what it is: a wrong turn may be the first side of a wrong turn of the middle layer,
 * so nothing is asked back until the other side has had time to be reported. `write` names it the way the cube is held, as one
 * turn of the middle layer where it is one.
 */
export function useBack<T extends StripTurn>(turn: T | undefined): { back: T | undefined; write: (turn: StripTurn) => string } {
  const { link } = useApp();
  const hold = link.hold.value ?? link.asked.value;
  const made = link.wide.value;
  // The first side of a slice and a turn of two layers look the same until the other side is reported, or isn't.
  const wide = !!turn && !!backAsWide(turn, made, true).wide;
  const waits = !!turn?.wrong && (!!turn.unsure || wide);
  const [settled, setSettled] = useState<StripTurn['id'] | null>(null);
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setSettled(turn!.id), OTHER_SIDE_MS);
    return () => clearTimeout(timer);
  }, [waits, turn?.id, turn?.text, wide]);
  return { back: turn?.wrong && (!waits || settled === turn.id) ? backAsWide(turn, made, true) : undefined, write: (one) => backText(hold, backAsWide(one, made, true)) };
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
export function useNextTurn(read: () => NextOnCube): void {
  const { link, picture: { live } } = useApp();
  const active = useActive().value;
  useEffect(() => {
    if (!active) return;
    const stop = effect(() => {
      const { turn, middle, wait, unshown } = read();
      // A turn of two layers is taken back as one: the arrow is on both, and the picture knows which side stays.
      const wide = turn && !middle ? backAsWide(turn, link.wide.value, true).wide : undefined;
      const next = middle ?? (wide ? { ...wide, wide: true } : turn ? parseTurn(turn.text) : null);
      const show = () => live.next(next, turn?.wrong, unshown);
      // What looks like a turn of two layers may be the first half of a slice: the other side has its time to be reported.
      const hold = wait || (wide ? OTHER_SIDE_MS : 0);
      if (!hold) return show();
      // No arrow for the second half yet, but the hands are on it already. Not for two layers: the picture isn't told to expect what may not be.
      live.next(null, false, wide ? unshown : { ...unshown, turn: next });
      const timer = setTimeout(show, hold);
      return () => clearTimeout(timer);
    });
    return () => { stop(); live.next(null); };
  }, [active, live, link]);
}

/**
 * Turns everything but these pieces of the real cube black, and looks from where they show, while this page is the one being
 * looked at. A mark at the back or underneath is looked at from further round until it shows by itself or has gone.
 */
export function useHighlight(highlight: Highlight | null): void {
  const { live } = useApp().picture;
  const active = useActive().value;
  useEffect(() => {
    if (!active || !highlight) return;
    live.highlight(highlight);
    live.lookAt(highlight.pieces ?? (highlight.goals?.length ? [] : null), highlight.colour, true);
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

/** The voice also listens for "help" and "hint", once the microphone is allowed. That's only asked for in a tap, never in the middle of a solve. */
export function useListening(): { /** It listens, too. */ on: boolean; problem: string; /** The voice as a whole. */ set: (on: boolean) => Promise<void> } {
  const { settings, cues } = useApp();
  const [problem, setProblem] = useState('');
  const set = async (voice: boolean) => {
    setProblem('');
    settings.cues.value = { ...settings.cues.peek(), voice };
    if (!voice || !cues.canListen) return;
    // Everything else may be changed while they're being asked.
    const listen = await cues.askToListen();
    settings.cues.value = { ...settings.cues.peek(), listen };
    if (!listen) setProblem(`Allow the microphone in ${Capacitor.isNativePlatform() ? 'iPhone Settings, Apps, Cube Coach' : 'the browser’s settings'}`);
  };
  return { on: settings.cues.value.listen, problem, set };
}
