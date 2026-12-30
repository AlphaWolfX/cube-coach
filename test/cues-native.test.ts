import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Speaker } from '../src/cues/speaker';

const native = vi.hoisted(() => ({ say: vi.fn<Speaker['say']>(), stop: vi.fn<Speaker['stop']>(), voice: vi.fn<Speaker['voice']>() }));
vi.mock('@capacitor/core', async (original) => {
  const real = await original<typeof import('@capacitor/core')>();
  return { ...real, registerPlugin: (name: string, ...rest: []) => (name === 'Speech' ? native : real.registerPlugin(name, ...rest)) };
});
const { Cues } = await import('../src/cues');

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
  native.voice.mockReset().mockResolvedValue({ name: 'Ava', natural: true });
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

it('goes by the newest line only, and stops when it’s told to', async () => {
  const [first, second] = [vi.fn(), vi.fn()];
  const cues = new Cues();
  cues.talk('M two, U.', first);
  await vi.advanceTimersByTimeAsync(200);
  cues.talk('M two, U two.', second);
  await vi.advanceTimersByTimeAsync(200);
  expect([said(), first.mock.calls.length, second.mock.calls.length, native.stop.mock.calls.length]).toEqual([['M two, U.', 'M two, U two.'], 0, 0, 0]);
  cues.talk('');
  await vi.advanceTimersByTimeAsync(20_000);
  expect([first.mock.calls.length, second.mock.calls.length, native.stop.mock.calls.length]).toEqual([0, 0, 1]);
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

it('knows whether the voice is a natural one, and that a browser has nothing to choose', async () => {
  const cues = new Cues();
  expect(await cues.speaksNaturally()).toBe(true);
  native.voice.mockResolvedValue({ name: 'Samantha', natural: false });
  expect(await cues.speaksNaturally()).toBe(false);
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  expect(await cues.speaksNaturally()).toBeNull();
});
