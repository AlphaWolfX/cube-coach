/** The one sound the app makes: a wooden click for turning at an even speed. No browser needed, so it can be tested anywhere. */

/** Decibels below the loudest a phone can play. */
const PEAK_DB = -14;
const HZ = 1_975.53;
/** Milliseconds until it has faded by 60 dB. */
export const BEAT_MS = 20;
/** A small bar that is struck rings at these multiples of its lowest note, and wood loses the high ones almost at once. */
const BAR = [{ multiple: 1, level: 1, decay: 1 }, { multiple: 2.757, level: 0.35, decay: 0.45 }, { multiple: 5.404, level: 0.12, decay: 0.25 }];
const KNOCK = { level: 0.7, ms: 6 };
const ATTACK_MS = 0.8;
const FADED = Math.log(1_000);

export const fromDecibels = (dB: number): number => 10 ** (dB / 20);

/** The samples, from -1 to 1. The same every time. */
export function renderBeat(sampleRate: number): Float32Array<ArrayBuffer> {
  const perMs = sampleRate / 1_000;
  const samples = new Float32Array(Math.ceil(BEAT_MS * perMs));
  const { length } = samples;
  for (const { multiple, level: loud, decay } of BAR) {
    // Too high to be played at this sample rate, or to be heard.
    if (HZ * multiple > Math.min(18_000, sampleRate * 0.45)) continue;
    const turn = (2 * Math.PI * HZ * multiple) / sampleRate;
    const fade = Math.exp(-FADED / (BEAT_MS * decay * perMs));
    for (let n = 0, level = loud; n < length; n++, level *= fade) samples[n] += level * Math.sin(turn * n);
  }

  const noise = noiseMaker();
  const fade = Math.exp(-FADED / (KNOCK.ms * perMs));
  // Keeps the knock below about 5 kHz: a tap, not a hiss.
  const soften = 1 - Math.exp((-2 * Math.PI * 5_000) / sampleRate);
  for (let n = 0, level = KNOCK.level, soft = 0; n < length && level > 0.001; n++, level *= fade) {
    soft += soften * (noise() - soft);
    samples[n] += level * soft;
  }

  const attack = ATTACK_MS * perMs;
  const tail = Math.min(length / 4, 4 * perMs);
  const shaped = samples.map((v, n) => v * Math.min(1, n / attack, (length - 1 - n) / tail));
  const gain = fromDecibels(PEAK_DB) / shaped.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  return shaped.map((v) => v * gain);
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
