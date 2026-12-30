import { describe, expect, it } from 'vitest';
import { SOUNDS, type SoundName, renderSound, soundLength } from '../src/cues/sounds';

const RATE = 48_000;
const NAMES = Object.keys(SOUNDS) as SoundName[];
const rendered = new Map(NAMES.map((name) => [name, renderSound(name, RATE)]));
const loudest = (samples: Float32Array) => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
const dB = (v: number) => 20 * Math.log10(v);

/** How strongly one frequency is present in a stretch of sound. */
function strength(samples: Float32Array, hz: number): number {
  let [re, im] = [0, 0];
  samples.forEach((v, n) => {
    const angle = (2 * Math.PI * hz * n) / RATE;
    re += v * Math.cos(angle);
    im += v * Math.sin(angle);
  });
  return Math.hypot(re, im) / samples.length;
}

describe('the sounds', () => {
  it.each(NAMES)('%s is short, clean and as loud as planned', (name) => {
    const samples = rendered.get(name)!;
    expect(dB(loudest(samples))).toBeCloseTo(SOUNDS[name].peak, 1);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(samples.length / RATE).toBeLessThan(name === 'best' ? 0.9 : 0.45);
    // Starts and ends in silence, so nothing clicks.
    expect(dB(Math.abs(samples[0]))).toBeLessThan(-70);
    expect(dB(Math.abs(samples[samples.length - 1]))).toBeLessThan(-70);
    // Starts at once: it's at full strength within 5 ms.
    expect(loudest(samples.slice(0, RATE * 0.005))).toBeGreaterThan(loudest(samples.slice(0, RATE * 0.05)) * 0.7);
  });

  it('are all notes of A major', () => {
    const scale = [0, 2, 4, 5, 7, 9, 11];
    for (const name of NAMES) for (const { hz } of SOUNDS[name].strikes) {
      const semitones = 12 * Math.log2(hz / 440);
      expect(Math.abs(semitones - Math.round(semitones))).toBeLessThan(0.01);
      expect(scale).toContain(((Math.round(semitones) % 12) + 12) % 12);
    }
  });

  it.each(NAMES)('%s has the pitch it should, above any other note nearby', (name) => {
    for (const { at, hz, decay } of SOUNDS[name].strikes) {
      const from = Math.round((at / 1_000) * RATE);
      const strike = rendered.get(name)!.slice(from, from + Math.round((decay / 1_000) * RATE));
      const off = 2 ** (4 / 12);
      expect(strength(strike, hz)).toBeGreaterThan(1.5 * Math.max(strength(strike, hz * off), strength(strike, hz / off)));
    }
  });

  it('keep the commonest quietest and the calls you must not miss loudest', () => {
    const peaks = Object.fromEntries(NAMES.map((name) => [name, loudest(rendered.get(name)!)]));
    expect(Math.min(...Object.values(peaks))).toBe(Math.min(peaks['turn-right'], peaks.step));
    expect(Math.max(...Object.values(peaks))).toBe(peaks['inspection-12']);
  });

  it('last as long at any sample rate, and take no time to make', () => {
    const before = performance.now();
    for (const name of NAMES) expect(Math.abs((renderSound(name, 44_100).length / 44_100) * 1_000 - soundLength(name))).toBeLessThan(0.1);
    expect(performance.now() - before).toBeLessThan(500);
  });
});
