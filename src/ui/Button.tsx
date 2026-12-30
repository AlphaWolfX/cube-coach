import './controls.css';
import type { ComponentChildren } from 'preact';
import { Icon, type IconName } from './Icon';
import { classes } from './reactive';

export interface ButtonProps {
  children: ComponentChildren;
  onPress: () => void;
  /** `primary` is the one white button a screen may have, `beside` a small dark one next to it. `quiet` is only text. */
  kind?: 'primary' | 'beside' | 'quiet';
  /** Text in red, for deleting. */
  danger?: boolean;
  disabled?: boolean;
  /** Still working: it can't be pressed and breathes slowly. */
  busy?: boolean;
  /** Said aloud instead of the text. */
  label?: string;
  /** For one that stands for something switched on or off. */
  pressed?: boolean;
}

export function Button({ children, onPress, kind = 'primary', danger, disabled, busy, label, pressed }: ButtonProps) {
  return (
    <button type="button" class={classes('button', `button-${kind}`, danger && 'red')} disabled={disabled || busy}
      aria-busy={busy || undefined} aria-label={label} aria-pressed={pressed} onClick={onPress}>
      <span>{children}</span>
    </button>
  );
}

export interface IconButtonProps {
  /** An icon's name, or a drawing such as `<Battery />`. */
  icon: IconName | ComponentChildren;
  /** Said aloud: the icon has no text. */
  label: string;
  onPress: () => void;
  /** On a round dark background, for buttons that lie over other things. */
  filled?: boolean;
  disabled?: boolean;
  /** For buttons that switch something on and off. */
  pressed?: boolean;
}

export function IconButton({ icon, label, onPress, filled, disabled, pressed }: IconButtonProps) {
  return (
    <button type="button" class={classes('icon-button', filled && 'icon-button-filled')} aria-label={label} title={label}
      aria-pressed={pressed} disabled={disabled} onClick={onPress}>
      {typeof icon === 'string' ? <Icon name={icon as IconName} /> : icon}
    </button>
  );
}
