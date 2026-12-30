import { type ReadonlySignal, Signal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';

/** A plain value, or a signal for values that change often. */
export type Live<T> = T | ReadonlySignal<T>;

export const read = <T>(value: Live<T>): T => (value instanceof Signal ? value.value : value as T);

/** An element's own size in points, kept current. */
export function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => setSize((old) => (old.width === element.clientWidth && old.height === element.clientHeight
      ? old : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return size;
}

export const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');
