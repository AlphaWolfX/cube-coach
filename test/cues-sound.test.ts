import { expect, it } from 'vitest';
import { BEAT_MS, renderBeat } from '../src/cues/beat';

const loudest = (samples: Float32Array) => samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
const dB = (v: number) => 20 * Math.log10(v);

it.each([44_100, 48_000])('the beat is short and clean at %i Hz', (rate) => {
  const samples = renderBeat(rate);
  expect(dB(loudest(samples))).toBeCloseTo(-14, 1);
  expect(samples.every(Number.isFinite)).toBe(true);
  expect(Math.abs((samples.length / rate) * 1_000 - BEAT_MS)).toBeLessThan(0.1);
  // Starts and ends in silence, so nothing clicks.
  expect(dB(Math.abs(samples[0]))).toBeLessThan(-70);
  expect(dB(Math.abs(samples[samples.length - 1]))).toBeLessThan(-70);
  // Starts at once: it's at full strength within 5 ms.
  expect(loudest(samples.slice(0, rate * 0.005))).toBeGreaterThan(loudest(samples) * 0.7);
});
