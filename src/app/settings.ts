import { type Signal, signal } from '@preact/signals';
import { CUE_SETTINGS, type CueSettings, readCueSettings } from '../cues';
import type { Store } from '../storage/store';
import { SESSION_MINUTES } from '../training';
import { ARROW_STYLES, type ArrowStyle } from '../view3d';

export const ARROW_NAMES: Record<ArrowStyle, string> = { ribbon: 'Ribbon', chevrons: 'Chevrons', comet: 'Comet', slim: 'Slim', bold: 'Bold' };

/** Choices that are kept on this device. Setting a signal's value saves it. */
export class Settings {
  private readonly known = new Map<string, Signal<unknown>>();
  private readonly loading: Promise<void>[] = [];

  /** The 15-second countdown before a solve. */
  readonly inspection: Signal<boolean>;
  /** How long today's training takes. */
  readonly minutes: Signal<number>;
  /** How the steps of a solve are shown: around the cube, or under it. */
  readonly steps: Signal<'ring' | 'bar'>;
  /** How the arrow for the next turn looks. */
  readonly arrow: Signal<ArrowStyle>;
  /** Sound, touch, voice and control by the cube. Change it inside the tap: that's what allows sound to start. */
  readonly cues: Signal<Readonly<CueSettings>>;

  constructor(private readonly store: Store) {
    this.inspection = this.of('inspection', false);
    this.minutes = this.of('sessionMinutes', SESSION_MINUTES);
    this.steps = this.of<'ring' | 'bar'>('steps', 'ring');
    this.arrow = this.of<ArrowStyle>('arrow', ARROW_STYLES[0], (saved) => ARROW_STYLES.find((style) => style === saved) ?? ARROW_STYLES[0]);
    this.cues = this.of<Readonly<CueSettings>>('cues', CUE_SETTINGS, readCueSettings);
  }

  /**
   * The saved value of anything, or `usual` until it's loaded or set. Asking again gives
   * the same signal. `check` can repair a value saved by an older version.
   */
  of<T>(key: string, usual: T, check: (saved: unknown) => T = (saved) => saved as T): Signal<T> {
    const known = this.known.get(key) as Signal<T> | undefined;
    if (known) return known;
    const value = signal(usual);
    this.known.set(key, value as Signal<unknown>);
    let kept = usual;
    value.subscribe((next) => {
      if (next === kept) return;
      kept = next;
      this.store.set(key, next).catch(console.error);
    });
    this.loading.push(this.store.setting(key).then((saved) => {
      // Something chosen before this arrived is newer.
      if (saved !== undefined && kept === usual) value.value = kept = check(saved);
    }).catch(console.error));
    return value;
  }

  /** Resolves when everything asked for so far has its saved value. */
  async loaded(): Promise<void> { await Promise.all(this.loading); }
}
