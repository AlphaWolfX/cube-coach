import './Toast.css';
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

export interface ToastMessage { text: string; /** Adds an Undo button. */ undo?: () => void }

/** Long enough to change their mind, or only to read it. */
const [UNDO_MS, READ_MS] = [5_000, 2_500];
const current = signal<(ToastMessage & { id: number; leaving: boolean }) | null>(null);
let id = 0;

/** Shows one short message at the bottom for a moment. A new one takes its place. */
export function toast(text: string, undo?: () => void): void {
  current.value = { text, undo, id: ++id, leaving: false };
}

function dismiss(which: number): void {
  if (current.value?.id === which) current.value = { ...current.value, leaving: true };
}

/** Put this once at the end of the app. */
export function Toasts() {
  const message = current.value;
  const from = useRef(0);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => {
      if (message.leaving) { if (current.peek()?.id === message.id) current.value = null; } else dismiss(message.id);
    }, message.leaving ? 250 : message.undo ? UNDO_MS : READ_MS);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div class="toasts" role="status">
      {message && (
        <div key={message.id} class="toast" data-leaving={message.leaving || undefined}
          onPointerDown={(event) => { from.current = event.clientY; }}
          onPointerMove={(event) => { if (event.buttons && event.clientY - from.current > 12) dismiss(message.id); }}>
          <span>{message.text}</span>
          {message.undo && <button type="button" onClick={() => { message.undo!(); dismiss(message.id); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}
