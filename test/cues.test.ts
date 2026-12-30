import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUE_SETTINGS, Cues, readCueSettings, watchVoices } from '../src/cues';
import { pickVoice } from '../src/cues/voices';

const RATE = 8_000;
const VOICES = [
  { name: 'Albert', lang: 'en-US', voiceURI: 'a', localService: true },
  { name: 'Eddy (English (UK))', lang: 'en-GB', voiceURI: 'com.apple.eloquence.en-GB.Eddy', localService: true },
  { name: 'Samantha', lang: 'en-US', voiceURI: 's', localService: true },
  { name: 'Daniel (Enhanced)', lang: 'en-GB', voiceURI: 'd', localService: true },
  { name: 'Amélie', lang: 'fr-CA', voiceURI: 'f', localService: true },
];

/** Everything that is started: [milliseconds, 'beat' or words]. */
let heard: [number, string][] = [];
const names = () => heard.map(([, what]) => what);
/** How many milliseconds of beats really came out, since audio that's turned off only pauses what's playing. */
let beatsFor = (): number => 0;
/** A finger on the screen. */
let tap = () => {};

interface Phone {
  /** How long audio takes to come on; null means it never does. */
  resumeAfter?: number | null;
  /** How long audio still says it's running after being turned off. */
  suspendAfter?: number;
  voices?: typeof VOICES;
  /** 'refused' as in Chrome, with an error. 'stuck' accepts a line but never begins. */
  speech?: 'works' | 'refused' | 'stuck';
  /** An iPhone browser: before the first tap, speech is ignored without any error. In the installed app it just works. */
  needsTap?: boolean;
}

/** A phone, as far as sound goes, following WebKit's AudioContext.cpp and SpeechSynthesis.cpp. */
function pretendPhone({ resumeAfter = 0, suspendAfter = 0, voices = VOICES, speech = 'works', needsTap = false }: Phone = {}) {
  heard = [];
  let tapping = false;
  let allowed = !needsTap;
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  tap = () => {
    tapping = true;
    for (const event of ['pointerup', 'touchend', 'click']) page.dispatchEvent(new Event(event));
    tapping = false;
  };

  const later = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  const sources: { from: number; to: number; audio: FakeAudio }[] = [];
  beatsFor = () => Math.round(1_000 * sources.reduce((sum, { from, to, audio }) => sum + Math.max(0, Math.min(audio.currentTime, to) - from), 0));
  class FakeAudio {
    state = 'suspended';
    sampleRate = RATE;
    destination = {};
    private played = 0;
    private since: number | null = null;
    /** Turning on and off happens in the order it was asked for. */
    private turn = Promise.resolve();
    get currentTime() { return this.played + (this.since === null ? 0 : (performance.now() - this.since) / 1_000); }
    resume() {
      if (resumeAfter === null) return new Promise<void>(() => {});
      return (this.turn = this.turn.then(() => later(resumeAfter)).then(() => {
        this.since ??= performance.now();
        this.state = 'running';
      }));
    }
    suspend() {
      return (this.turn = this.turn.then(() => {
        this.played = this.currentTime;
        this.since = null;
        return later(suspendAfter);
      }).then(() => { this.state = 'suspended'; }));
    }
    createBuffer = (_: number, length: number) => ({ length, copyToChannel() {} });
    createBufferSource = () => {
      const audio = this;
      const sound = { from: 0, to: 0, audio };
      return {
        buffer: null as { length: number } | null, connect: (to: unknown) => to,
        start(when = 0) {
          const from = Math.max(when, audio.currentTime);
          sources.push(Object.assign(sound, { from, to: from + this.buffer!.length / RATE }));
          heard.push([Math.round(performance.now() + (from - audio.currentTime) * 1_000), 'beat']);
        },
        stop() { sound.to = Math.min(sound.to, audio.currentTime); },
      };
    };
  }
  class Utterance {
    volume = 1;
    onstart = () => {};
    onend = () => {};
    onerror = (_: { error: string }) => {};
    constructor(readonly text: string) {}
  }
  const queue: Utterance[] = [];
  const begin = () => {
    const [utterance] = queue;
    if (!utterance || speech === 'stuck') return;
    const words = utterance.text.trim();
    if (words) heard.push([Math.round(performance.now()), `“${words}”`]);
    setTimeout(() => utterance.onstart());
    setTimeout(() => {
      if (queue[0] !== utterance) return;
      queue.shift();
      utterance.onend();
      begin();
    }, 10 + words.length * 60);
  };
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    get speaking() { return queue.length > 0; },
    get pending() { return queue.length > 1; },
    speak(utterance: Utterance) {
      allowed ||= tapping;
      if (!allowed) return;
      queue.push(utterance);
      if (speech === 'refused') setTimeout(() => { queue.shift(); utterance.onerror({ error: 'not-allowed' }); });
      else if (queue.length === 1) begin();
      else if (utterance.text.trim()) heard.push([performance.now(), 'TWO LINES AT ONCE']);
    },
    cancel() {
      const [current] = queue.splice(0);
      if (current?.text.trim() && speech === 'works') heard.push([Math.round(performance.now()), 'cut off']);
      current?.onerror({ error: 'canceled' });
    },
  });
}

vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact: vi.fn(async () => {}), notification: vi.fn(async () => {}) },
  ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM' }, NotificationType: { Success: 'SUCCESS' },
}));

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); pretendPhone(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('where nothing is supported', () => {
  const everything = (cues: Cues) => {
    for (const what of ['tap', 'solved', 'best'] as const) cues.feel(what);
    const over = vi.fn();
    cues.talk('M two, U.', over);
    cues.talk('');
    cues.listen(() => {});
    cues.metronome(80);
    cues.metronome(null);
    cues.inspection(7_010);
    cues.inspection(6_990);
    cues.settings = { ...CUE_SETTINGS, voice: false };
    cues.settings = CUE_SETTINGS;
    cues.hush();
    return over;
  };

  it('stays silent and never fails, and nobody waits for it to have spoken', async () => {
    const warn = vi.spyOn(console, 'warn');
    vi.unstubAllGlobals();
    expect(everything(new Cues())).toHaveBeenCalledOnce();
    await pass(20_000);
    expect(warn).not.toHaveBeenCalled();
  });

  it('survives a browser that refuses everything', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refuse = class { constructor() { throw new Error('no'); } };
    vi.stubGlobal('AudioContext', refuse);
    vi.stubGlobal('SpeechSynthesisUtterance', refuse);
    everything(new Cues());
    await pass(20_000);
    pretendPhone({ resumeAfter: null, speech: 'refused' });
    everything(new Cues());
    await pass(20_000);
    expect(heard).toEqual([]);
  });
});

describe('the beat', () => {
  it('is even, changes speed without a stumble and stops', async () => {
    const cues = new Cues();
    cues.metronome(120);
    await pass(2_990);
    cues.metronome(60);
    await pass(3_000);
    cues.metronome(null);
    const beats = heard.map(([at]) => at - heard[0][0]);
    // The speed changes after beats that were already on their way.
    const gaps = beats.slice(1).map((at, i) => at - beats[i]);
    expect(gaps.filter((gap) => gap === 500).length).toBeGreaterThanOrEqual(5);
    expect(new Set(gaps)).toEqual(new Set([500, 1_000]));
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
    heard = [];
    await pass(3_000);
    expect(heard).toEqual([]);
  });

  it('stops beats that were already on their way, and begins again right after', async () => {
    for (const suspendAfter of [0, 15]) {
      pretendPhone({ suspendAfter });
      const cues = new Cues();
      cues.metronome(120);
      while (heard.length < 3) await pass(1);
      cues.hush();
      const before = beatsFor();
      await pass(1_000);
      expect(beatsFor()).toBe(before);
      cues.metronome(120);
      await pass(1_000);
      expect(beatsFor()).toBeGreaterThan(before);
    }
  });

  it('stays off if it’s stopped while still coming on, and after a tap that only allows it', async () => {
    pretendPhone({ resumeAfter: 50 });
    const contexts: AudioContext[] = [];
    const Audio = AudioContext;
    vi.stubGlobal('AudioContext', class extends Audio { constructor() { super(); contexts.push(this); } });
    const cues = new Cues();
    cues.metronome(120);
    await pass(20);
    cues.hush();
    await pass(1_000);
    tap();
    await pass(1_000);
    expect(heard).toEqual([]);
    expect(contexts.map(({ state }) => state)).toEqual(['suspended']);
    cues.metronome(120);
    await pass(200);
    expect(names()).toContain('beat');
  });
});

describe('the phone', () => {
  it('turns speech on with the first tap, whatever was tried before it', async () => {
    const begins: [string, () => Cues][] = [
      ['with voice on', () => new Cues()],
      ['with settings that arrive later', () => { const cues = new Cues({ ...CUE_SETTINGS, voice: false }); cues.settings = CUE_SETTINGS; return cues; }],
      ['after the app was left and reopened', () => { const cues = new Cues(); document.dispatchEvent(new Event('visibilitychange')); return cues; }],
      ['after trying to speak', () => { const cues = new Cues(); cues.talk('Never said.'); return cues; }],
    ];
    for (const [when, begin] of begins) {
      pretendPhone({ needsTap: true });
      const speak = vi.spyOn(speechSynthesis, 'speak');
      const cues = begin();
      await pass(100);
      expect(names(), when).toEqual([]);
      cues.talk('');
      speak.mockClear();
      tap();
      tap();
      expect(speak, when).toHaveBeenCalledOnce();
      await pass(100);
      tap();
      expect(speak, when).toHaveBeenCalledOnce();
      cues.talk('Ub perm.');
      await pass(2_000);
      expect(names(), when).toEqual(['“Ub perm.”']);
    }
  });

  it('stops everything when the app is hidden', async () => {
    const cues = new Cues();
    tap();
    await pass(100);
    cues.metronome(120);
    await pass(1_200);
    cues.talk('M two, U prime, M.');
    await pass(100);
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(names()).toEqual(['beat', 'beat', 'beat', '“M two, U prime, M.”', 'cut off']);
    await pass(5_000);
    expect(heard).toHaveLength(5);
  });

  it('vibrates in the installed app only, and doesn’t mind if it can’t', async () => {
    const felt = () => [...vi.mocked(Haptics.impact).mock.calls, ...vi.mocked(Haptics.notification).mock.calls].map(([options]) => Object.values(options!)[0]);
    const feelAll = (settings = CUE_SETTINGS) => {
      const cues = new Cues(settings);
      for (const what of ['solved', 'tap', 'best'] as const) cues.feel(what);
    };
    feelAll();
    expect(felt()).toEqual([]);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    feelAll({ ...CUE_SETTINGS, touch: false });
    expect(felt()).toEqual([]);
    vi.mocked(Haptics.impact).mockRejectedValue(new Error('Not implemented'));
    feelAll();
    await pass(100);
    expect(felt()).toEqual(['MEDIUM', 'LIGHT', 'SUCCESS']);
  });
});

describe('voice', () => {
  it('says nothing when it’s off, and tells when it’s over', async () => {
    const over = vi.fn();
    new Cues({ ...CUE_SETTINGS, voice: false }).talk('Ub perm.', over);
    expect(over).toHaveBeenCalledOnce();
    await pass(3_000);
    expect(heard).toEqual([]);
    new Cues().talk('Ub perm.', over);
    await pass(100);
    expect([names(), over.mock.calls.length]).toEqual([['“Ub perm.”'], 1]);
    await pass(3_000);
    expect(over).toHaveBeenCalledTimes(2);
  });

  it('calls 8 and 12 seconds of an inspection', async () => {
    const cues = new Cues();
    for (const left of [7_010, 6_990]) cues.inspection(left);
    await pass(3_000);
    for (const left of [3_010, 2_990]) cues.inspection(left);
    await pass(3_000);
    expect(names()).toEqual(['“8 seconds.”', '“12 seconds.”']);
  });

  it('ends every line it began, and then says only the newest one, as it is by then', async () => {
    const cues = new Cues();
    cues.talk('R, U, R prime, U prime.');
    await pass(400);
    cues.talk('R prime, F.');
    await pass(100);
    let due = 'R two, U prime.';
    cues.talk(() => due);
    due = 'U prime.';
    await pass(3_000);
    expect(names()).toEqual(['“R, U, R prime, U prime.”', '“U prime.”']);
    cues.talk('Go back. U prime.');
    await pass(100);
    // That's done before it could be said.
    cues.talk(() => '');
    await pass(3_000);
    cues.talk('R two.');
    cues.talk('');
    await pass(3_000);
    expect([names().slice(2), cues.isTalking]).toEqual([['“Go back. U prime.”'], false]);
  });

  it('ends the line it’s at when they’ve gone on, and stops at once only when it’s told to or can’t wait', async () => {
    const cues = new Cues();
    cues.talk('T perm. Sexy move.');
    await pass(100);
    cues.talk('R prime, F.');
    cues.finish();
    await pass(3_000);
    expect(names()).toEqual(['“T perm. Sexy move.”']);
    cues.talk('Look for the red green pair.');
    await pass(100);
    cues.talk('R prime, F.');
    for (const left of [7_010, 6_990]) cues.inspection(left);
    cues.talk('U prime.');
    await pass(3_000);
    expect(names().slice(1)).toEqual(['“Look for the red green pair.”', 'cut off', '“8 seconds.”', '“U prime.”']);
    cues.talk('T perm.');
    await pass(100);
    cues.settings = { ...CUE_SETTINGS, voice: false };
    await pass(3_000);
    expect(names().slice(5)).toEqual(['“T perm.”', 'cut off']);
  });

  it('picks a natural voice in the phone’s accent', () => {
    expect(pickVoice(VOICES, 'en-US')?.name).toBe('Samantha');
    expect(pickVoice(VOICES, 'en-GB')?.name).toBe('Daniel (Enhanced)');
    expect(pickVoice(VOICES, 'en-AU')?.name).toBe('Samantha');
    expect(pickVoice(VOICES, 'fr-CA')?.name).toBe('Samantha');
    expect(pickVoice([...VOICES, { ...VOICES[2], name: 'Ava (Premium)' }], 'en-US')?.name).toBe('Ava (Premium)');
    expect(pickVoice(VOICES.slice(0, 2), 'en-US')).toBeNull();
  });

  it('speaks with the one they chose, or the best one if that’s gone', () => {
    expect(pickVoice(VOICES, 'en-US', 'd')?.name).toBe('Daniel (Enhanced)');
    expect(pickVoice(VOICES, 'en-US', 'gone')?.name).toBe('Samantha');
  });

  it('tells which voices there are, best first, and says when that changes', async () => {
    let change = () => {};
    Object.assign(speechSynthesis, { addEventListener: (_: string, tell: () => void) => { change = tell; } });
    const lists: string[][] = [];
    const stop = watchVoices((voices) => { lists.push(voices.map(({ name, about }) => `${name}: ${about}`)); });
    await pass(1);
    expect(lists).toEqual([['Samantha: American', 'Daniel: Enhanced, British']]);
    VOICES.push({ name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'ava', localService: false });
    change();
    await pass(1);
    VOICES.pop();
    expect(lists[1]).toEqual(['Samantha: American', 'Ava: Natural, American, needs a connection', 'Daniel: Enhanced, British']);
    stop();
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(1);
    expect(lists).toHaveLength(2);
  });
});

it('reads saved settings, whatever they are', () => {
  for (const saved of [undefined, null, 'yes', 3, [], { voice: 'no', speaksWith: 4 }]) expect(readCueSettings(saved)).toEqual(CUE_SETTINGS);
  expect(readCueSettings({ sound: false, voice: false, listen: true, speaksWith: 'ava' })).toEqual({ ...CUE_SETTINGS, voice: false, listen: true, speaksWith: 'ava' });
});
