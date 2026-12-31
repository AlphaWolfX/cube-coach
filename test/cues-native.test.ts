import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhoneHeard, Speaker } from '../src/cues/speaker';

type Tell = (about: never) => void;
const native = vi.hoisted(() => ({
  say: vi.fn<Speaker['say']>(), stop: vi.fn<Speaker['stop']>(), prepare: vi.fn<Speaker['prepare']>(), voices: vi.fn<Speaker['voices']>(),
  listen: vi.fn<Speaker['listen']>(), deafen: vi.fn<Speaker['deafen']>(), addListener: vi.fn<(event: string, tell: Tell) => Promise<{ remove(): Promise<void> }>>(),
}));
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: (name: string, ...rest: []) => (name === 'Speech' ? native : real.registerPlugin(name, ...rest)) };
});
const { CUE_SETTINGS, Cues, voiceInUse, watchVoices } = await import('../src/cues');
const { Ear } = await import('../src/cues/ear');
const { Metronome } = await import('../src/cues/metronome');

/** Ends the line that's being said. */
let end: (said: boolean) => void = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  vi.spyOn(Capacitor, 'isPluginAvailable').mockImplementation((name) => name === 'Speech');
  native.say.mockReset().mockImplementation(() => {
    end(false);
    return new Promise((resolve) => { end = (said) => resolve({ said }); });
  });
  native.stop.mockReset().mockImplementation(async () => end(false));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const said = () => native.say.mock.calls.map(([{ words }]) => words);

it('speaks with the phone’s own voice in the installed app, and knows when that’s over', async () => {
  const over = vi.fn();
  new Cues().talk('U B perm.', over);
  await vi.advanceTimersByTimeAsync(800);
  expect([said(), over.mock.calls.length]).toEqual([['U B perm.'], 0]);
  end(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(over).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(over).toHaveBeenCalledOnce();
});

it('lets a line end before the newest one, and stops when it’s told to', async () => {
  const cues = new Cues();
  cues.talk('M two, U.');
  await vi.advanceTimersByTimeAsync(200);
  cues.talk('M two, U two.');
  cues.talk('M two, U.');
  await vi.advanceTimersByTimeAsync(200);
  expect(said()).toEqual(['M two, U.']);
  end(true);
  await vi.advanceTimersByTimeAsync(10);
  expect(said()).toEqual(['M two, U.', 'M two, U.']);
  cues.talk('M two.');
  cues.talk('');
  await vi.advanceTimersByTimeAsync(20_000);
  expect([said().length, native.stop.mock.calls.length]).toEqual([2, 1]);
  cues.hush();
  expect(native.stop).toHaveBeenCalledOnce();
});

it('goes on if the phone never says that a line has ended, or can’t say it', async () => {
  const over = vi.fn();
  const cues = new Cues();
  cues.talk('Sune.', over);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(over).toHaveBeenCalledOnce();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  native.say.mockRejectedValue(new Error('No voice'));
  cues.talk('Antisune.', over);
  await vi.advanceTimersByTimeAsync(0);
  expect(over).toHaveBeenCalledTimes(2);
});

const AVA = { id: 'premium.Ava', name: 'Ava (Premium)', language: 'en-US', grade: 3 };
const SERENA = { id: 'enhanced.Serena', name: 'Serena (Enhanced)', language: 'en-GB', grade: 2 };
const SAMANTHA = { id: 'compact.Samantha', name: 'Samantha', language: 'en-US', grade: 1 };

it('speaks with the one they chose', async () => {
  const cues = new Cues({ ...CUE_SETTINGS, speaksWith: SERENA.id });
  cues.talk('Sune.');
  await vi.advanceTimersByTimeAsync(10);
  end(true);
  cues.settings = CUE_SETTINGS;
  cues.talk('Antisune.');
  await vi.advanceTimersByTimeAsync(10);
  expect(native.say.mock.calls.map(([line]) => line)).toEqual([{ words: 'Sune.', voice: SERENA.id }, { words: 'Antisune.', voice: '' }]);
});

it('tells which voices the phone has, best first, also once one was downloaded', async () => {
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  let change = () => {};
  const remove = vi.fn(async () => {});
  native.addListener.mockReset().mockImplementation(async (_, tell) => { change = tell as () => void; return { remove }; });
  native.voices.mockReset().mockResolvedValue({ voices: [SAMANTHA] });
  const lists: Parameters<Parameters<typeof watchVoices>[0]>[0][] = [];
  const stop = watchVoices((voices) => { lists.push(voices); });
  await vi.advanceTimersByTimeAsync(1);
  expect(voiceInUse(lists[0], SERENA.id)).toEqual({ id: SAMANTHA.id, name: 'Samantha', about: 'American', isPlain: true });
  native.voices.mockResolvedValue({ voices: [AVA, SERENA, SAMANTHA] });
  change();
  await vi.advanceTimersByTimeAsync(1);
  expect(voiceInUse(lists[1], '')).toEqual({ id: AVA.id, name: 'Ava', about: 'Premium, American', isPlain: false });
  expect(voiceInUse(lists[1], SERENA.id)).toMatchObject({ name: 'Serena', about: 'Enhanced, British', isPlain: false });
  stop();
  await vi.advanceTimersByTimeAsync(1);
  expect(remove).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});

it('makes the voice ready in the first tap, and again once they chose another', async () => {
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  native.prepare.mockReset().mockResolvedValue();
  const cues = new Cues();
  for (const _ of [1, 2]) page.dispatchEvent(new Event('click'));
  expect(native.prepare.mock.calls).toEqual([[{ lines: ['8 seconds.', '12 seconds.'], voice: '' }]]);
  cues.settings = { ...CUE_SETTINGS, speaksWith: AVA.id };
  expect(native.prepare).toHaveBeenLastCalledWith({ lines: ['8 seconds.', '12 seconds.'], voice: AVA.id });
  cues.settings = { ...CUE_SETTINGS, voice: false, speaksWith: SERENA.id };
  expect(native.prepare).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});

it('leaves the page’s sound alone in the installed app until there’s a beat', () => {
  const opened = vi.fn();
  vi.stubGlobal('AudioContext', class { state = 'suspended'; currentTime = 0; constructor() { opened(); } async resume() {} async suspend() {} });
  const beat = new Metronome();
  beat.wake();
  expect(opened).not.toHaveBeenCalled();
  beat.start(60);
  expect(opened).toHaveBeenCalledOnce();
  beat.stop();
  vi.unstubAllGlobals();
});

describe('listening with the app’s own microphone', () => {
  const listeners = new Map<string, Set<Tell>>();
  const tell = (event: string, about: object) => listeners.get(event)?.forEach((one) => one(about as never));
  const latest = () => native.listen.mock.lastCall![0].id;
  const hear = (part: number, ...guesses: string[]) => tell('heard', { id: latest(), part, guesses } satisfies PhoneHeard);
  beforeEach(() => {
    listeners.clear();
    native.listen.mockReset().mockResolvedValue();
    native.deafen.mockReset().mockResolvedValue();
    native.addListener.mockReset().mockImplementation(async (event, one) => {
      const all = listeners.get(event) ?? new Set();
      listeners.set(event, all.add(one));
      return { remove: async () => { all.delete(one); } };
    });
    // The web page's own would crackle.
    vi.stubGlobal('webkitSpeechRecognition', class { constructor() { throw new Error('not this one'); } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const pause = () => vi.advanceTimersByTimeAsync(3_000);

  it('hears a word each time it’s said, also if the text begins anew after a pause', async () => {
    const heard = vi.fn();
    const ear = new Ear();
    ear.listen(heard);
    await pause();
    hear(1, 'he');
    hear(1, 'help', 'held');
    hear(1, 'help');
    await pause();
    // It went on with it.
    hear(2, 'help okay');
    expect(heard).toHaveBeenCalledTimes(1);
    hear(2, 'help okay a hint');
    await pause();
    // It began anew and said so, and then without a word.
    hear(3, 'help');
    await pause();
    hear(3, 'help me with this one');
    hear(3, 'hint');
    expect(heard.mock.calls).toEqual([['help'], ['hint'], ['help'], ['hint']]);
    ear.stop();
    expect(native.deafen).toHaveBeenCalledOnce();
    await pause();
    expect([native.listen.mock.calls.length, [...listeners.values()].map(({ size }) => size)]).toEqual([1, [0, 0]]);
  });

  it('starts again if the phone stopped by itself, and takes nothing from before for new', async () => {
    const heard = vi.fn();
    const ear = new Ear();
    ear.listen(heard);
    await pause();
    const old = latest();
    tell('deaf', { id: old });
    await pause();
    expect(native.listen).toHaveBeenCalledTimes(2);
    tell('heard', { id: old, part: 1, guesses: ['help'] });
    tell('deaf', { id: old });
    await pause();
    expect([heard.mock.calls.length, native.listen.mock.calls.length]).toEqual([0, 2]);
    ear.stop();
  });

  it('knows whether it may listen', async () => {
    const may = new Ear().ask();
    await vi.advanceTimersByTimeAsync(10);
    expect([await may, native.deafen.mock.calls.length]).toEqual([true, 1]);
    native.listen.mockRejectedValue(Object.assign(new Error(), { code: 'not-allowed' }));
    expect(await new Ear().ask()).toBe(false);
    const ear = new Ear();
    ear.listen(() => {});
    await vi.advanceTimersByTimeAsync(20_000);
    expect(native.listen).toHaveBeenCalledTimes(3);
  });
});
