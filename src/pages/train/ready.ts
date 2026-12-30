import { useRef } from 'preact/hooks';
import { useApp } from '../../app/context';

/** Whether it's known where time goes, so that there's something to choose by. Once it is, a page carries on, whatever solves come in. */
export function useReady(): boolean {
  const { ready } = useApp().progress;
  const was = useRef(false);
  return was.current ||= ready.value;
}
