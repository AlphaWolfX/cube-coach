import { Capacitor } from '@capacitor/core';
import { $, show } from '../pages/dom';
import type { EntryName } from './entries';
import { keepScreenOn } from './link';
import { pageRate } from './meter';
import type { Stage } from './stage';
import { describe, describeDevice, stress } from './stress';

/** Runs the heat tests one after another and keeps the results in the order they were made. */
export class Tests {
  running: AbortController | null = null;
  private readonly results: string[] = [];
  private rate = '';
  private finishedAt = 0;

  constructor(
    private readonly stage: Stage,
    private readonly seconds: number,
    private readonly pause: number,
    private readonly done: () => void,
  ) {
    $('stop').addEventListener('click', () => this.running?.abort());
    $('copy').addEventListener('click', () => void this.copy());
  }

  async run(names: readonly EntryName[]): Promise<void> {
    const { stage } = this;
    const running = new AbortController();
    const { signal } = running;
    const hidden = () => { if (document.hidden) running.abort('Stopped, because the app was left.'); };
    const lost = () => running.abort('The picture was lost: the phone ran out of memory or graphics time.');
    document.addEventListener('visibilitychange', hidden);
    if (stage.chosen !== stage.live) await stage.choose(stage.live);
    this.running = running;
    this.showBusy(true);
    keepScreenOn();
    try {
      this.rate = rateText(await pageRate());
      for (const [i, name] of names.entries()) {
        // Everyone starts after the same rest, but a phone doesn't cool fully, so the order is recorded too.
        for (let left = i ? this.pause : 0; left > 0 && !signal.aborted; left--) {
          show('note', `Cooling down before ${name}, ${left} s`);
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        if (signal.aborted) break;
        await stage.choose(name);
        stage.unloadOthers();
        const loaded = stage.live === name && stage.loaded;
        if (!loaded) continue;
        const rest = this.finishedAt ? `, ${Math.round((performance.now() - this.finishedAt) / 1000)} s after the last` : '';
        loaded.canvas.addEventListener('webglcontextlost', lost);
        const result = await stress(loaded, (move) => stage.turnEntry(move), this.seconds,
          (left) => show('note', `Testing ${name}, ${left} s`), signal);
        loaded.canvas.removeEventListener('webglcontextlost', lost);
        this.finishedAt = performance.now();
        if (signal.aborted) break;
        this.results.push(result
          ? describe(`${this.results.length + 1}. ${name}${loaded.standIn ? ' (current cube)' : ''}${rest}`, result)
          : `${this.results.length + 1}. ${name}: it reported nothing`);
        this.showResults(`${this.rate}\n\n${this.results.join('\n\n')}`);
      }
    } finally {
      document.removeEventListener('visibilitychange', hidden);
      this.running = null;
      this.showBusy(false);
      show('note', typeof signal.reason === 'string' ? signal.reason : '');
      stage.refresh();
      this.done();
    }
  }

  private showBusy(busy: boolean): void {
    $('controls').hidden = busy;
    $('stop').hidden = !busy;
    document.querySelector('.choice')!.toggleAttribute('inert', busy);
    show('readout', '');
  }

  private showResults(text: string): void {
    $('results').querySelector('pre')!.textContent = text;
    $('results').hidden = false;
  }

  private async copy(): Promise<void> {
    const text = [this.rate, ...this.results, await describeDevice()].join('\n\n');
    const copied = await navigator.clipboard?.writeText(text).then(() => true, () => false);
    // Some in-app browsers block copying: then put all of it on screen to copy by hand.
    if (!copied) this.showResults(text);
    $('copy').textContent = copied ? 'Copied' : 'Hold the text to copy it';
    setTimeout(() => { $('copy').textContent = 'Copy'; }, 2000);
  }
}

function rateText(rate: number): string {
  if (rate > 100) return `The page draws ${rate} times a second.`;
  return `The page draws ${rate} times a second${Capacitor.isNativePlatform() ? ': 120 isn’t switched on in this build' : ''}.`;
}
