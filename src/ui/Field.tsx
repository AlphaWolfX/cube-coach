import './controls.css';
import { useId } from 'preact/hooks';

export interface FieldProps {
  value: string;
  onInput: (value: string) => void;
  /** Said aloud. What's shown is the hint inside the field. */
  label: string;
  hint?: string;
  problem?: string;
  /** Hides what's typed. */
  secret?: boolean;
  capitals?: boolean;
  onEnter?: () => void;
}

/** One line of text, never corrected or filled in by the phone. */
export function Field({ value, onInput, label, hint, problem, secret, capitals, onEnter }: FieldProps) {
  const id = useId();
  return (
    <div class="field">
      <input {...({ type: secret ? 'password' : 'text' } as { type: 'text' })} value={value} placeholder={hint} aria-label={label}
        aria-invalid={!!problem} aria-describedby={problem ? id : undefined}
        autocomplete="off" autocorrect="off" spellcheck={false} autocapitalize={capitals ? 'characters' : 'off'} enterkeyhint="done"
        onInput={(event) => onInput(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') onEnter?.(); }} />
      <p id={id} class="small red" role="alert">{problem}</p>
    </div>
  );
}
