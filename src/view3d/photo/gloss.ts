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

/** The same numbers as FACELETS in cube/state.ts. */
int stickerAt(int face, float row, float column) { return face * 9 + int(row + 1.5) * 3 + int(column + 1.5); }
int stickerOn(vec3 at, bvec3 side) {
  vec3 c = clamp(floor(at + 0.5), -1.0, 1.0);
  if (side.y) return at.y > 0.0 ? stickerAt(0, c.z, c.x) : stickerAt(3, -c.z, c.x);
  if (side.x) return at.x > 0.0 ? stickerAt(1, -c.y, -c.z) : stickerAt(4, -c.y, c.z);
  return at.z > 0.0 ? stickerAt(2, -c.y, c.x) : stickerAt(5, -c.y, -c.x);
}

/**
 * A layer part-way through a turn sticks out past its neighbours, and the flat sides beside it mirror it sharply. Stored
 * light is too coarse for that, so this looks where the reflection goes. Turning layer and still part count as two blocks.
 * from, d: in the axes the other block was in before the turn. low, high: its corners. rough: how far a blurred reflection
 * fans out. Gives how much of a sharp and of a blurred reflection the block fills, the sticker hit, or -1 for a hidden side,
 * the side that was hit, and how far away it is.
 */
vec2 neighbour(vec3 from, vec3 d, vec3 low, vec3 high, float rough, out int sticker, out bvec3 side, out float far) {
  vec3 inverse = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-6);
  vec3 a = (low - from) * inverse;
  vec3 b = (high - from) * inverse;
  vec3 near = min(a, b);
  vec3 beyond = max(a, b);
  float enter = max(max(near.x, near.y), near.z);
  float leave = min(min(beyond.x, beyond.y), beyond.z);
  far = enter;
  // How deep the ray is inside the block halfway through it, or how wide it misses. Smooth everywhere, unlike the length of its path.
  float halfway = max(0.5 * (enter + leave), 0.0);
  vec3 past = abs(from + d * halfway - 0.5 * (low + high)) - 0.5 * (high - low);
  float through = -length(max(past, 0.0)) - min(max(max(past.x, past.y), past.z), 0.0);
  vec2 blur = vec2(clamp(fwidth(through), 1e-4, 0.03), halfway * rough + 0.02);
  vec2 hit = smoothstep(0.0, 1.0, clamp(through / blur + 0.5, 0.0, 1.0));
  vec3 at = from + d * enter;
  side = equal(vec3(enter), near);
  sticker = -1;
  if (abs(dot(at, vec3(side))) < 1.4) {
    // A hidden side: only its rim has the colour of the stickers around it.
    vec3 rim = abs(at) * vec3(not(side));
    float most = max(max(rim.x, rim.y), rim.z);
    if (most < 1.486) return hit;
    bvec3 next = equal(rim, vec3(most));
    sticker = stickerOn(at, next);
    return hit;
  }
  sticker = stickerOn(at, side);
  return hit;
}

vec2 upTo(vec2 x) { return x / sqrt(1.0 + x * x); }

/**
 * The slim lights that rounded edges catch, seen in direction d. change: how much d differs from one pixel to the next.
 * spread: how far the reflection fans out, for a mirror and for the rough layer. clear: how much of each light the rough
 * layer can see; what blocks the mirror's single direction is up to the caller.
 */
vec2 strips(vec3 place, vec3 d, vec3 change, vec2 spread, vec2 clear) {
  vec2 sum = vec2(0.0);
  for (int i = 0; i < ${mirrored.length}; i++) {
    float towards = -dot(d, STRIP_FACING[i]);
    if (towards <= 0.05) continue;
    vec3 off = STRIP_AT[i] - place;
    float far = -dot(off, STRIP_FACING[i]) / towards;
    vec3 hit = d * far - off;
    vec2 at = vec2(dot(hit, STRIP_ACROSS[i]), dot(hit, STRIP_UP[i]));
    // A pixel covers more of the reflection where the surface curves, so blur by that much too.
    vec2 pixel = far * vec2(dot(change, abs(STRIP_ACROSS[i])), dot(change, abs(STRIP_UP[i])));
    vec2 size = STRIP_SIZE[i].xy;
    vec2 wide = sqrt(pixel * pixel + pow(2.0 * spread.x * far, 2.0));
    vec2 share = clamp((min(at + wide * 0.5, size) - max(at - wide * 0.5, -size)) / wide, 0.0, 1.0);
    vec2 soft = sqrt(pixel * pixel * 0.25 + pow(spread.y * far, 2.0));
    vec2 rough = 0.5 * (upTo((at + size) / soft) - upTo((at - size) / soft));
    sum += STRIP_SIZE[i].z * vec2(share.x * share.y, rough.x * rough.y * clear[i]);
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
