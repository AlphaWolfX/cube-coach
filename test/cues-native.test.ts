import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Speaker } from '../src/cues/speaker';

const native = vi.hoisted(() => ({ say: vi.fn<Speaker['say']>(), stop: vi.fn<Speaker['stop']>(), voices: vi.fn<Speaker['voices']>(), addListener: vi.fn<Speaker['addListener']>() }));
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: (name: string, ...rest: []) => (name === 'Speech' ? native : real.registerPlugin(name, ...rest)) };
});
const { CUE_SETTINGS, Cues, voiceInUse, watchVoices } = await import('../src/cues');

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
  native.addListener.mockReset().mockImplementation(async (_, tell) => { change = tell; return { remove }; });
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
