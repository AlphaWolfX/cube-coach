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
  it('hears it in the middle of other words, once each time it’s said, and never turns the microphone off for that', async () => {
    const heard = vi.fn();
    const ear = new Ear();
    ear.listen(heard);
    await vi.advanceTimersByTimeAsync(20);
    latest().hear('uh what');
    latest().hear('helpful');
    expect(heard).not.toHaveBeenCalled();
    latest().hear('uh what', 'okay Help me');
    // Browsers tell everything they've heard again each time, and change their mind.
    latest().hear('uh what', 'okay held me');
    latest().hear('uh what', 'okay help me');
    await vi.advanceTimersByTimeAsync(3_000);
    latest().hear('uh what', 'okay help me', 'yes');
    expect(heard.mock.calls).toEqual([['help']]);
    latest().hear('uh what', 'okay help me', 'yes', 'and a hint');
    expect(heard.mock.calls).toEqual([['help'], ['hint']]);
    // Twice in one breath is still one.
    latest().hear('uh what', 'okay help me', 'yes', 'and a hint hint');
    await vi.advanceTimersByTimeAsync(3_000);
    latest().hear('uh what', 'okay help me', 'yes', 'and a hint hint', 'hint');
    expect(heard).toHaveBeenCalledTimes(3);
    // Someone else wants to know from now on.
    const other = vi.fn();
    ear.listen(other);
    await vi.advanceTimersByTimeAsync(3_000);
    latest().hear('uh what', 'okay help me', 'yes', 'and a hint hint', 'hint', 'help');
    expect([heard.mock.calls.length, other.mock.calls]).toEqual([3, [['help']]]);
    expect([Recognition.all.length, latest().isOn]).toEqual([1, true]);
    ear.stop();
    expect(latest().isOn).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(Recognition.all).toHaveLength(1);
  });

  it('tells the two words apart, by any guess at what was said', async () => {
    const heard = vi.fn();
    new Ear().listen(heard);
    await vi.advanceTimersByTimeAsync(20);
    const words: string[] = [];
    for (const [said, word] of [['help me', 'help'], ['a hint please', 'hint'], ['Hint', 'hint'], ['mint', 'hint'], ['help', 'help']]) {
      latest().hear(...words.concat('a hunt', said));
      words.push('a hunt', said);
      expect(heard, said).toHaveBeenLastCalledWith(word);
      await vi.advanceTimersByTimeAsync(3_000);
    }
    // One recording, and two guesses at it.
    latest().onresult?.({ results: [...words.map((transcript) => [{ transcript }]), [{ transcript: 'hand' }, { transcript: 'hint' }]] });
    expect(heard).toHaveBeenLastCalledWith('hint');
    expect(heard).toHaveBeenCalledTimes(6);
  });

  it('goes on after a silence, but gives up where it keeps failing or isn’t allowed', async () => {
    const ear = new Ear();
    const heard = vi.fn();
    ear.listen(heard);
    for (const count of [1, 2, 3]) {
      await vi.advanceTimersByTimeAsync(8_000);
      expect(Recognition.all).toHaveLength(count);
      latest().end('no-speech');
      await vi.advanceTimersByTimeAsync(500);
    }
    latest().hear('help');
    expect(heard).toHaveBeenCalledOnce();
    ear.stop();
    for (const [error, count] of [['network', 2], ['not-allowed', 1]] as const) {
      Recognition.all = [];
      Recognition.refuses = error;
      ear.listen(heard);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(Recognition.all, error).toHaveLength(count);
      ear.stop();
    }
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
