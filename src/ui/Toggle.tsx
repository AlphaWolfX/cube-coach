import './controls.css';

export interface ToggleProps { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }

export function Toggle({ on, onChange, label, disabled }: ToggleProps) {
  return (
    <button type="button" class="toggle" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
      onClick={() => onChange(!on)}><span /></button>
  );
}
