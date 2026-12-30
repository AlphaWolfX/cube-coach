/** Every sound the app makes, worked out from a few numbers. No browser needed, so it can be tested anywhere. */

export type SoundName =
  | 'turn-right' | 'turn-wrong' | 'scrambled' | 'inspection-8' | 'inspection-12' | 'solved' | 'best'
  | 'drill-right' | 'drill-wrong' | 'step' | 'heard' | 'metronome';

type Material = 'wood' | 'glass';

interface Strike {
  /** Milliseconds after the sound begins. */
  at: number;
  hz: number;
  /** Milliseconds until it has faded by 60 dB. */
  decay: number;
  material: Material;
  /** How much of the sharp knock at the start is heard, from 0 to 1. */
  knock: number;
}

interface Sound { peak: number; strikes: Strike[] }

/** A small bar that is struck rings at these multiples of its lowest note. */
const BAR = [1, 2.757, 5.404];
/** Wood loses its high ringing almost at once; glass keeps it, which is what tells it from a beep. */
const MATERIALS: Record<Material, { levels: number[]; decays: number[] }> = {
  wood: { levels: [1, 0.35, 0.12], decays: [1, 0.45, 0.25] },
  glass: { levels: [1, 0.4, 0.18], decays: [1, 0.8, 0.5] },
};
const ATTACK_MS = 0.8;
const KNOCK_MS = 6;
const FADED = Math.log(1_000);

/** All notes are from A major, so any two that meet still sound right together. */
const [C5, E5, A5, C6, E6, A6, B6] = [554.37, 659.26, 880, 1108.73, 1318.51, 1760, 1975.53];

const wood = (at: number, hz: number, decay: number, knock: number): Strike => ({ at, hz, decay, material: 'wood', knock });
const glass = (at: number, hz: number, decay: number, knock: number): Strike => ({ at, hz, decay, material: 'glass', knock });

/**
 * `peak` is in dB below the loudest a phone can play. The commonest sound is the quietest.
 * Wrong is lower than right, but no lower than E5: a phone's small speaker loses the notes below.
 */
export const SOUNDS: Record<SoundName, Sound> = {
  'turn-right': { peak: -20, strikes: [wood(0, A6, 35, 0.5)] },
  'turn-wrong': { peak: -11.5, strikes: [wood(0, E5, 130, 0.25)] },
  scrambled: { peak: -17, strikes: [wood(0, A5, 60, 0.3), glass(90, E6, 220, 0.1)] },
  'inspection-8': { peak: -13, strikes: [glass(0, E6, 250, 0.15)] },
  'inspection-12': { peak: -11, strikes: [glass(0, E6, 120, 0.15), glass(140, E6, 250, 0.15)] },
  solved: { peak: -14, strikes: [wood(0, A5, 70, 0.3), glass(60, A6, 350, 0.08)] },
  best: { peak: -14, strikes: [wood(0, A5, 70, 0.3), glass(60, E6, 160, 0.1), glass(150, A6, 450, 0.08)] },
  'drill-right': { peak: -17, strikes: [wood(0, E6, 50, 0.3), glass(70, A6, 180, 0.1)] },
  'drill-wrong': { peak: -12, strikes: [wood(0, E5, 80, 0.25), wood(100, C5, 120, 0.2)] },
  step: { peak: -20, strikes: [glass(0, C6, 140, 0.12)] },
  heard: { peak: -19, strikes: [wood(0, A6, 30, 0.4), wood(50, A6, 30, 0.4)] },
  metronome: { peak: -14, strikes: [wood(0, B6, 20, 0.7)] },
};

/** Milliseconds until the last strike has faded away. */
export const soundLength = (name: SoundName): number =>
  Math.max(...SOUNDS[name].strikes.map(({ at, decay }) => at + decay));

export const fromDecibels = (dB: number): number => 10 ** (dB / 20);

/** The samples of one sound, from -1 to 1. The same every time. */
export function renderSound(name: SoundName, sampleRate: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.ceil((soundLength(name) * sampleRate) / 1_000));
  for (const strike of SOUNDS[name].strikes) addStrike(samples, strike, sampleRate);
  const loudest = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const gain = fromDecibels(SOUNDS[name].peak) / loudest;
  return samples.map((v) => v * gain);
}

function addStrike(samples: Float32Array, { at, hz, decay, material, knock }: Strike, sampleRate: number): void {
  const perMs = sampleRate / 1_000;
  const start = Math.round(at * perMs);
  const length = Math.min(Math.round(decay * perMs), samples.length - start);
  const { levels, decays } = MATERIALS[material];
  const strike = new Float32Array(length);

  BAR.forEach((multiple, i) => {
    // Too high to be played at this sample rate, or to be heard.
    if (hz * multiple > Math.min(18_000, sampleRate * 0.45)) return;
    const turn = (2 * Math.PI * hz * multiple) / sampleRate;
    const fade = Math.exp(-FADED / (decay * decays[i] * perMs));
    for (let n = 0, level = levels[i]; n < length; n++, level *= fade) strike[n] += level * Math.sin(turn * n);
  });

  const noise = noiseMaker();
  const fade = Math.exp(-FADED / (KNOCK_MS * perMs));
  // Keeps the knock below about 5 kHz: a tap, not a hiss.
  const soften = 1 - Math.exp((-2 * Math.PI * 5_000) / sampleRate);
  for (let n = 0, level = knock, soft = 0; n < length && level > 0.001; n++, level *= fade) {
    soft += soften * (noise() - soft);
    strike[n] += level * soft;
  }

  const attack = ATTACK_MS * perMs;
  const tail = Math.min(length / 4, 4 * perMs);
  let loudest = 0;
  for (let n = 0; n < length; n++) {
    strike[n] *= Math.min(1, n / attack, (length - 1 - n) / tail);
    loudest = Math.max(loudest, Math.abs(strike[n]));
  }
  for (let n = 0; n < length; n++) samples[start + n] += strike[n] / loudest;
}

/** Evenly spread numbers from -1 to 1, the same ones every time (mulberry32). */
function noiseMaker(): () => number {
  let seed = 1;
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1;
  };
}
