/** Reflections: what the plastic mirrors, and how strongly. Separate from the stored soft light. */
import { PANELS, STUDIO } from './studio';
import { type Triple, unit } from './matrix';

const number = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const vector = (v: readonly number[]) => `vec${v.length}(${v.map(number).join(', ')})`;
const mirrored = PANELS.filter((panel) => panel.reflected);
const { patches, sheen } = STUDIO.light;

/** Steps in the table of how strongly each surface reflects, from edge-on to straight on. */
export const SHINE_STEPS = 64;

export const GLOSS = /* glsl */ `
/** Share reflected at each slant: coat, shell, inner plastic, black. */
uniform sampler2D shine;

vec4 shineAt(float slant) {
  return texture(shine, vec2((slant * ${number(SHINE_STEPS - 1)} + 0.5) / ${number(SHINE_STEPS)}, 0.5));
}

const vec4 PATCHES[${patches.length}] = vec4[](${patches.map((p) => vector([...unit(p.towards as unknown as Triple), p.strength])).join(', ')});
const float TIGHTNESS[${patches.length}] = float[](${patches.map((p) => number(p.tightness)).join(', ')});

/** The soft surroundings. blur is 0 for a mirror, larger for rougher surfaces. */
float surroundings(vec3 d, float blur) {
  float sum = ${number(sheen)};
  for (int i = 0; i < ${patches.length}; i++) {
    float wide = 1.0 / (1.0 + TIGHTNESS[i] * blur);
    sum += PATCHES[i].w * wide * pow(max(dot(d, PATCHES[i].xyz), 0.0), TIGHTNESS[i] * wide);
  }
  return sum;
}

const vec3 STRIP_AT[${mirrored.length}] = vec3[](${mirrored.map((p) => vector(p.at)).join(', ')});
const vec3 STRIP_ACROSS[${mirrored.length}] = vec3[](${mirrored.map((p) => vector(p.across)).join(', ')});
const vec3 STRIP_UP[${mirrored.length}] = vec3[](${mirrored.map((p) => vector(p.up)).join(', ')});
const vec3 STRIP_FACING[${mirrored.length}] = vec3[](${mirrored.map((p) => vector(p.facing)).join(', ')});
const vec3 STRIP_SIZE[${mirrored.length}] = vec3[](${mirrored.map((p) => vector([p.size[0] / 2, p.size[1] / 2, p.radiance])).join(', ')});

float upTo(float x) { return x / sqrt(1.0 + x * x); }

/** The slim lights that rounded edges catch. spread: how far the reflection fans out, for a mirror and for the rough layer. */
vec2 strips(vec3 place, vec3 d, vec2 spread) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < ${mirrored.length}; i++) {
    float towards = -dot(d, STRIP_FACING[i]);
    vec3 off = STRIP_AT[i] - place;
    float far = -dot(off, STRIP_FACING[i]) / max(towards, 0.05);
    vec3 hit = d * far - off;
    vec2 at = vec2(dot(hit, STRIP_ACROSS[i]), dot(hit, STRIP_UP[i]));
    // A pixel covers more of the reflection where the surface curves, so blur by that much too.
    vec2 pixel = min(fwidth(at), 4.0) * 0.5;
    if (towards <= 0.05) continue;
    vec2 size = STRIP_SIZE[i].xy;
    for (int k = 0; k < 2; k++) {
      vec2 soft = sqrt(pixel * pixel + pow(spread[k] * far, 2.0));
      vec2 a = (at + size) / soft;
      vec2 b = (at - size) / soft;
      sum[k] += STRIP_SIZE[i].z * 0.25 * (upTo(a.x) - upTo(b.x)) * (upTo(a.y) - upTo(b.y));
    }
  }
  return sum;
}
`;

/** Unpolarised reflection of plastic with this index of refraction, for a ray at this slant. */
function mirrorShare(slant: number, index: number): number {
  const g2 = index * index - 1 + slant * slant;
  if (g2 <= 0) return 1;
  const g = Math.sqrt(g2);
  const a = (g - slant) / (g + slant);
  const b = (slant * (g + slant) - 1) / (slant * (g - slant) + 1);
  return 0.5 * a * a * (1 + b * b);
}

/** Share of even surroundings that a rough plastic surface (GGX) reflects towards an eye at this slant. */
export function shineOf(slant: number, roughness: number, index: number): number {
  const a = Math.max(roughness * roughness, 1e-3);
  const v = Math.max(slant, 0.01);
  const side = Math.sqrt(1 - v * v);
  const smith = (c: number) => 2 * c / (c + Math.sqrt(a * a + (1 - a * a) * c * c));
  let sum = 0;
  let all = 0;
  const rings = 24;
  const spokes = 32;
  for (let i = 0; i < rings; i++) {
    const u = (i + 0.5) / rings;
    const cos = Math.sqrt((1 - u) / (1 + (a * a - 1) * u));
    const sin = Math.sqrt(1 - cos * cos);
    for (let j = 0; j < spokes; j++) {
      const hx = sin * Math.cos((j + 0.5) / spokes * 2 * Math.PI);
      const vh = side * hx + v * cos;
      const lz = 2 * vh * cos - v;
      if (vh <= 0 || lz <= 0) continue;
      const weight = smith(v) * smith(lz) * vh / (v * cos);
      sum += weight * mirrorShare(vh, index);
      all += weight;
    }
  }
  return all ? sum / Math.max(all, rings * spokes * 0.05) : 1;
}

/** A lower specular level is the same as a plastic that bends light less. */
export function indexAt(index: number, level: number): number {
  const f = ((index - 1) / (index + 1)) ** 2 * level;
  return (1 + Math.sqrt(f)) / (1 - Math.sqrt(f));
}

export function shineTable(): Float32Array {
  const { shell, inner, black } = STUDIO;
  const out = new Float32Array(SHINE_STEPS * 4);
  for (let i = 0; i < SHINE_STEPS; i++) {
    const slant = i / (SHINE_STEPS - 1);
    out.set([
      mirrorShare(Math.max(slant, 0.005), shell.coatIor),
      shineOf(slant, shell.roughness, shell.ior),
      shineOf(slant, inner.roughness, shell.ior),
      shineOf(slant, black.roughness, indexAt(shell.ior, black.specular)),
    ], i * 4);
  }
  return out;
}
