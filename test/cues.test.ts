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

/** Everything that would be heard: [milliseconds, sound or words]. */
let heard: [number, string][] = [];
const names = () => heard.map(([, what]) => what);

/** A phone, as far as sound goes. `resumeAfter` is how long audio takes to come on; null means it never does. */
function pretendPhone({ resumeAfter = 0 as number | null, voices = VOICES, speech = 'works' as 'works' | 'not-allowed' } = {}) {
  heard = [];
  const known = new Map((Object.keys(SOUNDS) as SoundName[]).map((name) => [renderSound(name, RATE).join(), name]));
  class FakeAudio {
    state = 'suspended';
    sampleRate = RATE;
    destination = {};
    private readonly born = performance.now();
    get currentTime() { return (performance.now() - this.born) / 1_000; }
    resume() {
      return new Promise<void>((resolve) => {
        if (resumeAfter !== null) setTimeout(() => { this.state = 'running'; resolve(); }, resumeAfter);
      });
    }
    async suspend() { this.state = 'suspended'; }
    createBuffer = () => ({ name: '', copyToChannel(samples: Float32Array) { this.name = known.get(samples.join())!; } });
    createGain = () => ({ gain: { value: 1 }, connect: (to: unknown) => to });
    createBufferSource = () => {
      const audio = this;
      return {
        buffer: null as { name: string } | null, playbackRate: { value: 1 }, connect: (to: unknown) => to,
        start(when = 0) { heard.push([Math.round(performance.now() + Math.max(0, (when - audio.currentTime) * 1_000)), this.buffer!.name]); },
      };
    };
  }
  class Utterance {
    volume = 1;
    onend = () => {};
    onerror = (_: { error: string }) => {};
    constructor(readonly text: string) {}
  }
  let saying: { utterance: Utterance; timer: ReturnType<typeof setTimeout> } | null = null;
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    speak(utterance: Utterance) {
      if (!utterance.text.trim()) return;
      if (speech === 'not-allowed') { setTimeout(() => utterance.onerror({ error: speech })); return; }
      if (saying) heard.push([performance.now(), 'TWO LINES AT ONCE']);
      heard.push([Math.round(performance.now()), `“${utterance.text}”`]);
      saying = { utterance, timer: setTimeout(() => { saying = null; utterance.onend(); }, utterance.text.length * 60) };
    },
    cancel() {
      if (!saying) return;
      clearTimeout(saying.timer);
      const { utterance } = saying;
      saying = null;
      heard.push([Math.round(performance.now()), 'cut off']);
      setTimeout(() => utterance.onerror({ error: 'canceled' }));
    },
  });
}

vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact: vi.fn(async () => {}), notification: vi.fn(async () => {}) },
  ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM' }, NotificationType: { Success: 'SUCCESS' },
}));

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const speaking = { ...CUE_SETTINGS, voice: true };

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
    pretendPhone({ resumeAfter: null, speech: 'not-allowed' });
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

  it('turns audio off after three quiet minutes, and back on for the next cue', async () => {
    const suspend = vi.spyOn((globalThis as unknown as { AudioContext: { prototype: AudioContext } }).AudioContext.prototype, 'suspend');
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
  it('turns sound and speech on with a tap, and stops them when the app is hidden', async () => {
    const page = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal('document', page);
    const speak = vi.spyOn(speechSynthesis, 'speak');
    const cues = new Cues(speaking);
    await pass(100);
    expect(speak).not.toHaveBeenCalled();
    for (const event of ['pointerup', 'touchend', 'click', 'click']) page.dispatchEvent(new Event(event));
    expect(speak).toHaveBeenCalledOnce();
    await pass(100);
    cues.metronome(120);
    await pass(1_200);
    cues.cue('explain', 'Red first. It brings blue round, ready for one more turn.');
    await pass(100);
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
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
    expect(heard).toEqual([[now, 'best'], [now + 870, '“New best. 47.3.”']]);
  });

  it('speaks inspection calls instead of playing them, but plays them if it can’t', async () => {
    const count = async () => {
      const cues = new Cues(speaking);
      cues.inspection(7_010);
      cues.inspection(6_990);
      await pass(500);
      return names();
    };
    expect(await count()).toEqual(['“8 seconds.”']);
    pretendPhone({ voices: [] });
    expect(await count()).toEqual(['inspection-8']);
    pretendPhone({ speech: 'not-allowed' });
    expect(await count()).toEqual(['inspection-8']);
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

  it('never reads out turns, and keeps whole sentences up to 12 words', () => {
    for (const text of ["Do R U R' U'.", 'Turn U2 first.', 'F R U then stop.', 'Finish with Rw.', 'R’ brings it back.', '', '  ']) {
      expect(speakable(text)).toBeNull();
    }
    expect(speakable('Matching corners left, a pair on each side of them: T.')).toBe('Matching corners left, a pair on each side of them: T.');
    expect(speakable('Hold the L at the back left.')).toBe('Hold the L at the back left.');
    expect(speakable('The F perm swaps two edges.')).toBe('The F perm swaps two edges.');
    expect(speakable('New best. 47.3.')).toBe('New best. 47.3.');
    expect(speakable('OLL took longest.')).toBe('O L L took longest.');
    expect(speakable('Look for the second pair while you place the first. Start with blue and red.'))
      .toBe('Look for the second pair while you place the first.');
    expect(speakable('one two three four five six seven eight nine ten eleven twelve thirteen')).toBeNull();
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
  const give = async (cues: Cues, begin?: Cue) => {
    cues.openControl(SOLVED, { next });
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
  expect(await give(new Cues({ ...CUE_SETTINGS, control: false }))).toBe(0);
  expect(await give(new Cues(), 'start')).toBe(0);
  expect(await give(new Cues(), 'scrambled')).toBe(0);
  expect(await give(new Cues())).toBe(1);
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
    state = SOLVED;
    cues = new Cues();
    let phase = '';
    flow = new SolveFlow({
      scrambler: { scramble: async () => SCRAMBLE, path: async (from, to) => pathBetween(from, to) },
      save: () => { cues.cue('solved'); cues.openControl(state, { next, again }); },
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
    await pass(500);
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
