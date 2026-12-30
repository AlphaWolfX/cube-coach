import { Capacitor } from '@capacitor/core';
import { Haptics } from '@capacitor/haptics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CubeMove } from '../src/bluetooth/session';
import { CUE_SETTINGS, type Cue, Cues, newBest, pace, readCueSettings } from '../src/cues';
import { SOUNDS, type SoundName, renderSound } from '../src/cues/sounds';
import { pickVoice, speakable } from '../src/cues/voice';
import { SOLVED, applyTurn, applyTurns, invertTurns, parseTurns } from '../src/cube/state';
import { pathBetween } from '../src/scramble/generate';
import { SolveFlow } from '../src/solve/flow';

const RATE = 8_000;
const VOICES = [
  { name: 'Albert', lang: 'en-US', voiceURI: 'a', localService: true },
  { name: 'Eddy (English (UK))', lang: 'en-GB', voiceURI: 'com.apple.eloquence.en-GB.Eddy', localService: true },
  { name: 'Samantha', lang: 'en-US', voiceURI: 's', localService: true },
  { name: 'Daniel (Enhanced)', lang: 'en-GB', voiceURI: 'd', localService: true },
  { name: 'Amélie', lang: 'fr-CA', voiceURI: 'f', localService: true },
];

/** Everything that is started: [milliseconds, sound or words]. */
let heard: [number, string][] = [];
const names = () => heard.map(([, what]) => what);
/** How many milliseconds of each sound really came out, since audio that's turned off only pauses what's playing. */
let playedFor = (_: string): number => 0;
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

  const known = new Map((Object.keys(SOUNDS) as SoundName[]).map((name) => [renderSound(name, RATE).join(), name]));
  const later = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  const sources: { name: string; from: number; to: number; audio: FakeAudio }[] = [];
  playedFor = (name) => Math.round(1_000 * sources.filter((source) => source.name === name)
    .reduce((sum, { from, to, audio }) => sum + Math.max(0, Math.min(audio.currentTime, to) - from), 0));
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
    createBuffer = (_: number, length: number) => ({ name: '', length, copyToChannel(samples: Float32Array) { this.name = known.get(samples.join())!; } });
    createGain = () => ({ gain: { value: 1 }, connect: (to: unknown) => to });
    createBufferSource = () => {
      const audio = this;
      const sound = { name: '', from: 0, to: 0, audio };
      return {
        buffer: null as { name: string; length: number } | null, playbackRate: { value: 1 }, connect: (to: unknown) => to,
        start(when = 0) {
          const from = Math.max(when, audio.currentTime);
          sources.push(Object.assign(sound, { name: this.buffer!.name, from, to: from + this.buffer!.length / RATE }));
          heard.push([Math.round(performance.now() + (from - audio.currentTime) * 1_000), this.buffer!.name]);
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
const speaking = { ...CUE_SETTINGS, voice: true };
const listening = { ...CUE_SETTINGS, control: true };

beforeEach(() => { vi.useFakeTimers(); pretendPhone(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('where nothing is supported', () => {
  const everything = (cues: Cues) => {
    for (const cue of [...Object.keys(SOUNDS), 'start', 'tap', 'explain'] as Cue[]) cues.cue(cue, 'Red first.');
    cues.metronome(80);
    cues.metronome(null);
    cues.inspection(7_010);
    cues.inspection(6_990);
    cues.settings = { ...speaking, sound: false };
    cues.settings = speaking;
    cues.openControl(SOLVED, { next: () => {} });
    cues.cubeTilt({ x: 0, y: 0, z: 0, w: 1 });
    cues.cubeState(SOLVED);
    cues.cubeGone();
  };

  it('stays silent and never fails', async () => {
    const warn = vi.spyOn(console, 'warn');
    vi.unstubAllGlobals();
    everything(new Cues(speaking));
    await pass(20_000);
    expect(warn).not.toHaveBeenCalled();
  });

  it('survives a browser that refuses everything', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refuse = class { constructor() { throw new Error('no'); } };
    vi.stubGlobal('AudioContext', refuse);
    vi.stubGlobal('SpeechSynthesisUtterance', refuse);
    everything(new Cues(speaking));
    await pass(20_000);
    pretendPhone({ resumeAfter: null, speech: 'refused' });
    everything(new Cues(speaking));
    await pass(20_000);
    expect(heard).toEqual([]);
  });
});

describe('sound', () => {
  it('drops a cue that would come too late, and waits a little longer for the ones that matter', async () => {
    for (const [delay, expected] of [[100, ['turn-right', 'solved']], [300, ['solved']], [500, []]] as const) {
      pretendPhone({ resumeAfter: delay });
      new Cues().cue('turn-right');
      new Cues().cue('solved');
      await pass(1_000);
      expect(names()).toEqual(expected);
    }
  });

  it('is off when it’s switched off', async () => {
    const cues = new Cues({ ...CUE_SETTINGS, sound: false });
    cues.cue('solved');
    cues.metronome(120);
    await pass(2_000);
    expect(heard).toEqual([]);
  });

  it('keeps an even beat, changes speed without a stumble and stops', async () => {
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

  it('ends a sound that’s stopped, instead of playing the rest of it later', async () => {
    const stops: [string, (cues: Cues) => void, (cues: Cues) => void][] = [
      ['hushed', (cues) => cues.hush(), () => {}],
      ['the cube is gone', (cues) => cues.cubeGone(), () => {}],
      ['switched off and on', (cues) => { cues.settings = { ...CUE_SETTINGS, sound: false }; }, (cues) => { cues.settings = CUE_SETTINGS; }],
      ['hidden and shown', () => { Object.assign(document, { hidden: true }); document.dispatchEvent(new Event('visibilitychange')); },
        () => { Object.assign(document, { hidden: false }); document.dispatchEvent(new Event('visibilitychange')); }],
    ];
    for (const suspendAfter of [0, 15]) for (const [how, stop, back] of stops) {
      pretendPhone({ suspendAfter });
      const cues = new Cues();
      cues.cue('best');
      await pass(150);
      stop(cues);
      await pass(2_000);
      back(cues);
      cues.cue('turn-right');
      await pass(1_000);
      expect(playedFor('best'), how).toBeLessThanOrEqual(150);
      expect(playedFor('turn-right'), how).toBe(35);
    }
  });

  it('stops beats that were already on their way', async () => {
    const cues = new Cues();
    cues.metronome(120);
    while (heard.length < 3) await pass(1);
    cues.cubeGone();
    const before = playedFor('metronome');
    await pass(1_000);
    cues.cue('step');
    await pass(1_000);
    expect(playedFor('metronome')).toBe(before);
  });

  it('plays a cue right after being hushed, though audio still says it’s running', async () => {
    pretendPhone({ suspendAfter: 15 });
    const cues = new Cues();
    cues.cue('turn-right');
    await pass(500);
    cues.hush();
    cues.cue('solved');
    await pass(1_000);
    expect(playedFor('solved')).toBe(410);
  });

  it('stays off if it’s hushed while still coming on', async () => {
    pretendPhone({ resumeAfter: 50 });
    const contexts: AudioContext[] = [];
    const Audio = AudioContext;
    vi.stubGlobal('AudioContext', class extends Audio { constructor() { super(); contexts.push(this); } });
    const cues = new Cues();
    cues.cue('solved');
    await pass(20);
    cues.hush();
    await pass(1_000);
    expect(heard).toEqual([]);
    expect(contexts.map(({ state }) => state)).toEqual(['suspended']);
  });

  it('turns audio off after three quiet minutes, and back on for the next cue', async () => {
    const suspend = vi.spyOn(AudioContext.prototype, 'suspend');
    const cues = new Cues();
    cues.cue('step');
    await pass(179_000);
    expect(suspend).not.toHaveBeenCalled();
    await pass(2_000);
    expect(suspend).toHaveBeenCalledOnce();
    cues.cue('step');
    await pass(10);
    expect(names()).toEqual(['step', 'step']);
  });
});

describe('the phone', () => {
  it('turns speech on with the first tap, whatever was tried before it', async () => {
    const begins: [string, () => Cues][] = [
      ['with voice on', () => new Cues(speaking)],
      ['with settings that arrive later', () => { const cues = new Cues(); cues.settings = speaking; return cues; }],
      ['after the app was left and reopened', () => { const cues = new Cues(speaking); document.dispatchEvent(new Event('visibilitychange')); return cues; }],
      ['after trying to speak', () => { const cues = new Cues(speaking); cues.cue('explain', 'Never said.'); return cues; }],
    ];
    for (const [when, begin] of begins) {
      pretendPhone({ needsTap: true });
      const speak = vi.spyOn(speechSynthesis, 'speak');
      const cues = begin();
      await pass(100);
      expect(names(), when).toEqual([]);
      speak.mockClear();
      tap();
      tap();
      expect(speak, when).toHaveBeenCalledOnce();
      await pass(100);
      tap();
      expect(speak, when).toHaveBeenCalledOnce();
      cues.cue('explain', 'Red first.');
      await pass(2_000);
      expect(names(), when).toEqual(['“Red first.”']);
    }
  });

  it('stops everything when the app is hidden', async () => {
    const cues = new Cues(speaking);
    tap();
    await pass(100);
    cues.metronome(120);
    await pass(1_200);
    cues.cue('explain', 'Red first. It brings blue round, ready for one more turn.');
    await pass(100);
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(names()).toEqual(['metronome', 'metronome', 'metronome', '“Red first. It brings blue round, ready for one more turn.”', 'cut off']);
    await pass(5_000);
    expect(heard).toHaveLength(5);
  });

  it('vibrates for three things only, in the installed app only, and doesn’t mind if it can’t', async () => {
    const felt = () => [...vi.mocked(Haptics.impact).mock.calls, ...vi.mocked(Haptics.notification).mock.calls].map(([options]) => Object.values(options!)[0]);
    const everyCue = (settings = CUE_SETTINGS) => {
      const cues = new Cues(settings);
      for (const cue of [...Object.keys(SOUNDS), 'start', 'tap', 'explain'] as Cue[]) cues.cue(cue);
    };
    everyCue();
    expect(felt()).toEqual([]);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    everyCue({ ...CUE_SETTINGS, touch: false });
    expect(felt()).toEqual([]);
    vi.mocked(Haptics.impact).mockRejectedValue(new Error('Not implemented'));
    everyCue();
    await pass(100);
    expect(felt()).toEqual(['MEDIUM', 'LIGHT', 'SUCCESS']);
  });
});

describe('voice', () => {
  it('says the words after the sound, and nothing when it’s off', async () => {
    new Cues().cue('best', newBest(47_320));
    await pass(3_000);
    expect(names()).toEqual(['best']);
    heard = [];
    const now = performance.now();
    new Cues(speaking).cue('best', newBest(47_320));
    await pass(3_000);
    expect(heard).toEqual([[now, 'best'], [now + 600, '“New best. 47.3.”']]);
  });

  it('speaks inspection calls instead of playing them, but plays them if it can’t', async () => {
    const count = async (phone: Phone) => {
      pretendPhone(phone);
      const cues = new Cues(speaking);
      const now = performance.now();
      cues.inspection(7_010);
      cues.inspection(6_990);
      await pass(3_000);
      return heard.map(([at, what]) => [Math.round((at - now) / 10) * 10, what]);
    };
    expect(await count({})).toEqual([[0, '“8 seconds.”']]);
    // Without a voice, refused with an error, ignored without one, or accepted but never begun.
    const phones: Phone[] = [{ voices: [] }, { speech: 'refused' }, { needsTap: true }];
    for (const phone of phones) expect(await count(phone)).toEqual([[0, 'inspection-8']]);
    expect(await count({ speech: 'stuck' })).toEqual([[500, 'inspection-8']]);
  });

  it('never talks over itself: what matters more wins, and the rest is dropped', async () => {
    const cues = new Cues(speaking);
    cues.cue('drill-wrong', 'Yellow corner front left, before you start.');
    await pass(400);
    cues.cue('step', 'First pair.');
    await pass(400);
    cues.cue('inspection-8');
    await pass(3_000);
    expect(names()).toEqual(['drill-wrong', '“Yellow corner front left, before you start.”', 'step', 'cut off', '“8 seconds.”']);
  });

  it('goes quiet on the first turn of a solve', async () => {
    const cues = new Cues(speaking);
    cues.cue('explain', 'Red first. It brings blue round, ready for one more turn.');
    await pass(500);
    cues.cue('start');
    cues.cue('explain', 'Never said.');
    cues.cue('start');
    await pass(3_000);
    expect(names()).toEqual(['“Red first. It brings blue round, ready for one more turn.”', 'cut off']);
  });

  it('never reads out turns, however they’re written', () => {
    for (const text of [
      "Do R U R' U'.", 'Turn U2 first.', 'F R U then stop.', 'Finish with Rw.', 'R’ brings it back.', 'Turn R, then U.', 'U, then Sune.',
      'U, then wide sexy move, M, sexy move backwards.', 'Next: R.', "R-U-R'", "(R'U')", 'RUR’U’ twice.', 'R′ then U', 'Turn R/L.', 'The L move, then U2.',
      'The L move on its own.', 'Sune with r at both ends.', 'Start with an F turn.', '', '  ',
    ]) expect(speakable(text), text).toBeNull();
  });

  it('knows letters that are names', () => {
    for (const text of [
      'Matching corners left, a pair on each side of them: T.', 'Hold the L at the back left.', 'The F perm swaps two edges.', 'Look for a U-perm or Ua perm.',
      'Small L, back edge yellow, headlights on the right, no bar.', 'An L shape, front and right.', 'New best. 47.3.', 'I’d open blue first: it’s ready.',
    ]) expect(speakable(text), text).toBe(text);
    expect(speakable('OLL took longest.')).toBe('O L L took longest.');
  });

  it('can say every takeaway of a review', () => {
    // One of each kind that src/review writes, as long as they get.
    const takeaways = [
      'Finding the red-green pair took 12.2 s, but its pieces never moved during the pair before.',
      'Finding the red-green pair took 3.2 s: spot it while you finish the pair before.',
      'You stopped for 12.3 s between pairs: turn slower and watch for the next one.',
      'Your cross took 13 turns; every cross can be done in 8 or fewer.',
      'You stopped for 7.1 s during the cross: plan all four edges before your first turn.',
      'You stopped for 4.1 s after the cross: find a pair while you finish it.',
      'You stopped for 8.2 s in the middle of pairs: plan each one before starting it.',
      'Taking the red-green pair back out cost 3.2 s: open an empty slot instead.',
      'The red-green pair took 14 turns; about 8 is usual.',
      'You turned the whole cube 5 times during F2L: try filling back slots where they are.',
      'An extra OLL algorithm cost 3.2 s: check which way the shape points before you start.',
      'PLL went wrong partway and cost 3.2 s: repeat it slowly until your hands know it.',
      'An extra PLL algorithm cost 3.2 s: match the side colors before you start.',
      'You looked at OLL for 3.2 s: watch yellow as the last pair goes in.',
      'You looked at PLL for 3.2 s: two sides are enough to tell which it is.',
      'You stopped for 5.1 s partway through PLL: repeat it slowly until it flows.',
      'This was the Jb perm in two looks; learning it whole would save about 7.9 s.',
      'The Jb perm took two looks: in one it would save about 7.9 s.',
      'One Y perm was enough: check which side faces you, to save about 7.9 s.',
    ];
    for (const text of takeaways) expect(speakable(text), text).not.toBeNull();
    expect(speakable(takeaways[2])).toBe('You stopped for 12.3 seconds between pairs: turn slower and watch for the next one.');
    expect(speakable(takeaways[16])).toBe('This was the Jb perm in two looks; learning it whole would save about 7.9 seconds.');
  });

  it('keeps whole sentences, up to 16 words', () => {
    expect(speakable('Look for the second pair while you place the first. Start with the blue and red one.'))
      .toBe('Look for the second pair while you place the first.');
    const words = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen';
    expect(speakable(words)).toBe(words);
    expect(speakable(`${words} seventeen`)).toBeNull();
  });

  it('picks a natural voice in the phone’s accent', () => {
    expect(pickVoice(VOICES, 'en-US')?.name).toBe('Samantha');
    expect(pickVoice(VOICES, 'en-GB')?.name).toBe('Daniel (Enhanced)');
    expect(pickVoice(VOICES, 'en-AU')?.name).toBe('Samantha');
    expect(pickVoice(VOICES, 'fr-CA')?.name).toBe('Samantha');
    expect(pickVoice(VOICES.slice(0, 2), 'en-US')).toBeNull();
  });
});

it('takes no commands once something starts, or while that’s switched off', async () => {
  const next = vi.fn();
  const give = async (cues: Cues, begin?: Cue, learning = false) => {
    next.mockClear();
    cues.openControl(SOLVED, { next }, { learning });
    if (begin) cues.cue(begin);
    await pass(600);
    let state = SOLVED;
    for (let i = 0; i < 4; i++) {
      await pass(200);
      state = applyTurns(state, 'U');
      cues.cubeTurn({ turn: 'U', state, localTime: performance.now(), cubeTime: null });
    }
    await pass(1_000);
    return next.mock.calls.length;
  };
  expect(await give(new Cues(listening), 'start')).toBe(0);
  expect(await give(new Cues(listening), 'scrambled')).toBe(0);
  expect(await give(new Cues(listening))).toBe(1);
  // It's off at first, except for someone who's trying it out.
  expect(await give(new Cues())).toBe(0);
  expect(await give(new Cues(), undefined, true)).toBe(1);
});

it('words a record and a pace', () => {
  expect([47_320, 47_990, 60_000, 62_340, 125_000].map(newBest))
    .toEqual(['New best. 47.3.', 'New best. 47.9.', 'New best. 1 minute.', 'New best. 1 minute 2.3.', 'New best. 2 minutes 5.0.']);
  expect(pace(60, 45)).toBe(80);
});

it('reads saved settings, whatever they are', () => {
  for (const saved of [undefined, null, 'yes', 3, [], { sound: 'no' }]) expect(readCueSettings(saved)).toEqual(CUE_SETTINGS);
  expect(readCueSettings({ sound: false, voice: true, old: 1 })).toEqual({ ...speaking, sound: false });
});

describe.each(['before', 'after'] as const)('a whole session, with cues told %s the solve', (order) => {
  const SCRAMBLE = "R U2 F' L D2 B'";
  let state = SOLVED;
  let cues: Cues;
  let flow: SolveFlow;
  const next = vi.fn();
  const again = vi.fn();
  const more = vi.fn();

  async function turn(text: string, gap = 200) {
    for (const t of parseTurns(text)) for (const q of t.quarters === 2 ? [1, 1] as const : [t.quarters]) {
      await pass(gap);
      state = applyTurn(state, { face: t.face, quarters: q });
      const now = performance.now();
      const move: CubeMove = { turn: t.face + (q === 3 ? "'" : ''), state, localTime: now, cubeTime: now };
      if (order === 'before') cues.cubeTurn(move);
      flow.cubeTurn(move);
      if (order === 'after') cues.cubeTurn(move);
    }
  }

  beforeEach(async () => {
    next.mockClear();
    again.mockClear();
    more.mockClear();
    state = SOLVED;
    cues = new Cues(listening);
    let phase = '';
    flow = new SolveFlow({
      scrambler: { scramble: async () => SCRAMBLE, path: async (from, to) => pathBetween(from, to) },
      save: () => { cues.cue('solved'); cues.openControl(state, { next, again, more }); },
      changed: () => {
        cues.follow(flow.guide);
        if (flow.phase === 'solving' && phase !== 'solving') cues.cue('start');
        phase = flow.phase;
      },
      inspection: () => false,
    });
    flow.cubeState(state, 'GAN');
    await pass(1);
  });

  const TICKS = Array.from({ length: 5 }, () => 'turn-right');

  it('ticks through the scramble, is silent while solving and marks the end', async () => {
    await turn(SCRAMBLE);
    expect(names()).toEqual([...TICKS, 'scrambled']);
    heard = [];
    await pass(2_000);
    await turn(invertTurns(SCRAMBLE));
    expect(names()).toEqual(['solved']);
  });

  it('takes a command after the solve, without calling its turns wrong', async () => {
    await turn(SCRAMBLE);
    await turn(invertTurns(SCRAMBLE));
    await pass(600);
    heard = [];
    await turn('U U U U');
    expect(next).not.toHaveBeenCalled();
    await pass(550);
    expect(next).toHaveBeenCalledOnce();
    expect(names()).toEqual(['heard']);
    expect(state).toBe(SOLVED);
  });

  it('still says a turn was wrong once it can’t be a command', async () => {
    await turn(SCRAMBLE);
    await turn(invertTurns(SCRAMBLE));
    await pass(600);
    heard = [];
    await turn('U');
    expect(heard).toEqual([]);
    await turn('F');
    await pass(5);
    expect(names()).toEqual(['turn-wrong']);
    await turn("F' U'");
    await turn(SCRAMBLE);
    await pass(2_000);
    expect(names()).toEqual(['turn-wrong', ...TICKS, 'scrambled']);
    expect(next).not.toHaveBeenCalled();
  });

  it('says a wrong first turn was wrong before the next one is made', async () => {
    for (const wrong of ["R'", 'F']) {
      await turn(SCRAMBLE);
      await turn(invertTurns(SCRAMBLE));
      await pass(1_500);
      heard = [];
      await turn(wrong);
      const at = performance.now();
      await pass(2_000);
      expect(heard).toEqual([[at + 300, 'turn-wrong']]);
      await turn(invertTurns(wrong));
      expect(names()).toEqual(['turn-wrong']);
    }
  });

  it('takes a command after a slip on another side, and after more', async () => {
    await turn(SCRAMBLE);
    await turn(invertTurns(SCRAMBLE));
    await pass(1_500);
    heard = [];
    for (let i = 0; i < 2; i++) {
      for (let t = 0; t <= 2_000; t += 50) {
        await pass(50);
        const half = (Math.PI / 2) * Math.max(0, Math.sin((Math.PI * (t - 500)) / 800)) * (t < 1_300 ? 1 : 0);
        cues.cubeTilt({ x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) });
      }
      expect(more).toHaveBeenCalledTimes(i + 1);
    }
    await turn('R');
    await pass(1_100);
    await turn('B B B B');
    await pass(600);
    expect(next).toHaveBeenCalledOnce();
    expect(state).toBe(applyTurns(SOLVED, 'R'));
    expect(names()).toEqual(['heard', 'heard', 'turn-right', 'heard']);
  });

  it('takes no commands while scrambling, ready or solving', async () => {
    await turn('U U U U');
    await pass(1_000);
    await turn(SCRAMBLE);
    await pass(1_000);
    await turn("U U' U U'");
    await pass(1_000);
    expect(flow.phase).toBe('ready');
    await turn('U U U U');
    await pass(1_000);
    expect(state).toBe(applyTurns(SOLVED, SCRAMBLE));
    expect([next.mock.calls.length, again.mock.calls.length]).toEqual([0, 0]);
  });
});
