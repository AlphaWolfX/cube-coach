import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUE_SETTINGS, Cues } from '../src/cues';
import { Ear } from '../src/cues/ear';

/** What the browser is doing, following the Web Speech API. */
class Recognition {
  static all: Recognition[] = [];
  static refuses = '';
  static available = async () => 'available';
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
  processLocally = false;
  isOn = false;
  constructor() { Recognition.all.push(this); }
  start() {
    setTimeout(() => {
      if (Recognition.refuses) {
        this.onerror?.({ error: Recognition.refuses });
        this.onend?.();
        return;
      }
      this.isOn = true;
      this.onstart?.();
    }, 10);
  }
  abort() { this.isOn = false; }
  /** Browsers end it by themselves after a while. */
  end(error = '') {
    this.isOn = false;
    if (error) this.onerror?.({ error });
    this.onend?.();
  }
  hear(...words: string[]) { this.onresult?.({ results: words.map((transcript) => [{ transcript }]) }); }
}
const latest = () => Recognition.all.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  Recognition.all = [];
  Recognition.refuses = '';
  vi.stubGlobal('webkitSpeechRecognition', Recognition);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('listening for help and hint', () => {
  it('hears it once, in the middle of other words, and then stops', async () => {
    const heard = vi.fn();
    new Ear().listen(heard);
    await vi.advanceTimersByTimeAsync(20);
    latest().hear('uh what');
    latest().hear('helpful');
    expect(heard).not.toHaveBeenCalled();
    latest().hear('uh what', 'okay Help me');
    expect(heard).toHaveBeenCalledOnce();
    expect(latest().isOn).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(Recognition.all).toHaveLength(1);
  });

  it('tells the two words apart, by any guess at what was said', async () => {
    const ear = new Ear();
    const heard = vi.fn();
    for (const [said, word] of [['help me', 'help'], ['a hint please', 'hint'], ['Hint', 'hint'], ['mint', 'hint'], ['help', 'help']]) {
      ear.listen(heard);
      await vi.advanceTimersByTimeAsync(20);
      latest().hear('a hunt', said);
      expect(heard, said).toHaveBeenLastCalledWith(word);
    }
    ear.listen(heard);
    await vi.advanceTimersByTimeAsync(20);
    // One recording, and two guesses at it.
    latest().onresult?.({ results: [[{ transcript: 'hand' }, { transcript: 'hint' }]] });
    expect(heard).toHaveBeenLastCalledWith('hint');
    expect(heard).toHaveBeenCalledTimes(6);
  });

  it('goes on after a silence, but not if it isn’t allowed to', async () => {
    const ear = new Ear();
    const heard = vi.fn();
    ear.listen(heard);
    await vi.advanceTimersByTimeAsync(20);
    latest().end('no-speech');
    await vi.advanceTimersByTimeAsync(500);
    expect(Recognition.all).toHaveLength(2);
    latest().hear('help');
    expect(heard).toHaveBeenCalledOnce();
    Recognition.refuses = 'not-allowed';
    ear.listen(heard);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(Recognition.all).toHaveLength(3);
  });

  it('asks first, and from then on it works it out on the device if that can', async () => {
    const ear = new Ear();
    const asked = ear.ask();
    await vi.advanceTimersByTimeAsync(20);
    expect(await asked).toBe(true);
    expect(latest().isOn).toBe(false);
    ear.listen(() => {});
    expect(latest().processLocally).toBe(true);
    ear.stop();
    Recognition.refuses = 'service-not-allowed';
    const again = ear.ask();
    await vi.advanceTimersByTimeAsync(20);
    expect(await again).toBe(false);
  });

  it('only happens with the voice and the listening on', async () => {
    const cues = new Cues({ ...CUE_SETTINGS, voice: true });
    cues.listen(() => {});
    expect(Recognition.all).toHaveLength(0);
    cues.settings = { ...CUE_SETTINGS, voice: true, listen: true };
    cues.listen(() => {});
    await vi.advanceTimersByTimeAsync(20);
    expect(latest().isOn).toBe(true);
    cues.settings = { ...CUE_SETTINGS, voice: false, listen: true };
    expect(latest().isOn).toBe(false);
  });

  it('isn’t there without the browser’s help', async () => {
    vi.unstubAllGlobals();
    expect(new Cues().canListen).toBe(false);
    expect(await new Ear().ask()).toBe(false);
  });
});
