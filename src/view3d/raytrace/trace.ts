import { CAP, CORE_RADIUS, HALF, ROUND, TONGUE, WARP } from './shape';

/** A number as GLSL wants it. */
export const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** Radius of a true circle that bulges as far as an oval corner does. Cheap enough for rays. */
const circular = (radius: number, power: number) => (radius * (1 - 2 ** (-1 / power))) / (1 - Math.SQRT1_2);

/** The light maps: 27 slots with 6 sides each, as one 18 by 9 sheet of squares. */
export const TILES_ACROSS = 18;
export const TILES_DOWN = 9;

/** What every pass needs to know. Filled by `scene.ts`, in this order. */
export const SCENE = /* glsl */ `
layout(std140) uniform Scene {
  mat4 uClip;          // world to screen
  vec4 uEye;           // xyz; w = size of a pixel in units, at the cube
  vec4 uLayerX[3];     // how each layer is turned: its x, y and z axes in the world
  vec4 uLayerY[3];
  vec4 uLayerZ[3];
  vec4 uLow[3];        // the block of slots in each layer
  vec4 uHigh[3];
  vec4 uPieceX[27];    // a piece's own x, y and z axes, within its layer; w = kind
  vec4 uPieceY[27];    // w = layer
  vec4 uPieceZ[27];    // w = 1 when the mark is on it
  vec4 uSide[81];      // colour of the +x, +y, +z side of each piece; w = 1 when black
  vec4 uPanelAt[4];    // xyz; w = brightness
  vec4 uPanelU[4];     // half width; w = 1 when mirrored
  vec4 uPanelV[4];     // half height; w = radius of one part of it
  vec4 uFlux[40];      // each panel's light at a point, as a quadratic in x, y, z
  vec4 uPatch[3];      // direction, tightness
  vec4 uPatchPower;    // strengths; w = base
  vec4 uPlastic[4];    // coloured, black, inside, core: blur (GGX alpha), reflectance, coat
  vec4 uInside[27];    // each piece's frosted inside; w = how rough the piece is, 1 being usual
  vec4 uAir;           // light from everywhere; grey that reflections show for an inside; glow; waves
  vec4 uCells;         // honeycomb: cells to a cubie, width of a line, how dark it is
  vec4 uCore;
  vec4 uRim;
  vec4 uMark;
  vec4 uCount;         // layers
};
`;

/**
 * Exact tracing against the 26 pieces. To use it elsewhere, bind the Scene block and call:
 *
 *   trace(from, towards, self, at, t)  the first piece a ray meets: its slot, where on it, how far
 *   shade(from, towards, self, w)      contact shadow: the share of a small round light that's
 *                                      left visible; w is its radius over its distance
 *
 * Positions are in the world. `self` is the slot the ray starts on, or -1. No pass needs
 * noise, history or blur: every answer is solved, not sampled.
 */
export const TRACE = /* glsl */ `
const float H = ${f(HALF)};
const float R = ${f(ROUND)};

vec3 layerIn(int l, vec3 v) { return vec3(dot(v, uLayerX[l].xyz), dot(v, uLayerY[l].xyz), dot(v, uLayerZ[l].xyz)); }
vec3 layerOut(int l, vec3 v) { return v.x * uLayerX[l].xyz + v.y * uLayerY[l].xyz + v.z * uLayerZ[l].xyz; }
vec3 pieceIn(int s, vec3 v) { return vec3(dot(v, uPieceX[s].xyz), dot(v, uPieceY[s].xyz), dot(v, uPieceZ[s].xyz)); }
vec3 pieceOut(int s, vec3 v) { return v.x * uPieceX[s].xyz + v.y * uPieceY[s].xyz + v.z * uPieceZ[s].xyz; }
vec3 slotCell(int s) { return vec3(s % 3, (s / 3) % 3, s / 9) - 1.0; }

// Two sides meeting in a round corner: distance, and its slope along each.
float corner2(vec2 a, float r, out vec2 g) {
  a += r;
  vec2 m = max(a, 0.0);
  float l = length(m);
  if (l > 1e-5) { g = m / l; return l - r; }
  g = a.x > a.y ? vec2(1, 0) : vec2(0, 1);
  return max(a.x, a.y) - r;
}

// Signed distance to a piece in its own axes, and which way it grows. Convex.
float piece(int kind, vec3 q, out vec3 g) {
  if (kind == 3) {
    vec3 a = abs(q) - (H - R), m = max(a, 0.0);
    float l = length(m);
    if (l > 1e-5) { g = m / l * sign(q); return l - R; }
    g = a.x > max(a.y, a.z) ? vec3(sign(q.x), 0, 0) : a.y > a.z ? vec3(0, sign(q.y), 0) : vec3(0, 0, sign(q.z));
    return max(a.x, max(a.y, a.z)) - R;
  }
  if (kind == 2) {
    vec2 w;
    bool viaX = q.x < q.z;
    float t = corner2(vec2(-(viaX ? q.x : q.z) - H, abs(q.y) - H), ${f(circular(TONGUE.radius, TONGUE.power))}, w);
    vec3 tg = vec3(viaX ? -w.x : 0.0, w.y * sign(q.y), viaX ? 0.0 : -w.x);
    vec3 a = vec3(q.x - H, t, q.z - H) + R, m = max(a, 0.0);
    float l = length(m);
    if (l > 1e-5) { m /= l; g = vec3(m.x, 0, m.z) + m.y * tg; return l - R; }
    g = a.y > max(a.x, a.z) ? tg : a.x > a.z ? vec3(1, 0, 0) : vec3(0, 0, 1);
    return max(a.x, max(a.y, a.z)) - R;
  }
  vec2 w, m;
  float side = corner2(abs(q.xy) - ${f(CAP.half)}, ${f(circular(CAP.radius, CAP.power))}, w);
  float d = corner2(vec2(q.z - ${f(CAP.top)} + ${f(CAP.dome)} * dot(q.xy, q.xy), side), ${f(CAP.round)}, m);
  g = vec3(m.y * w * sign(q.xy) + m.x * ${f(2 * CAP.dome)} * q.xy, m.x);
  if (-q.z - ${f(CAP.bottom)} > d) { g = vec3(0, 0, -1); return -q.z - ${f(CAP.bottom)}; }
  return d;
}

// Nearest piece of one layer along a ray, walking slot by slot.
void traceLayer(int l, vec3 o, vec3 d, int self, inout float best, inout int slot, inout vec3 at) {
  vec3 lo = uLow[l].xyz, hi = uHigh[l].xyz;
  o = layerIn(l, o);
  d = layerIn(l, d);
  d = mix(d, vec3(1e-5), lessThan(abs(d), vec3(1e-5)));
  vec3 inv = 1.0 / d;
  vec3 a = (lo - 0.51 - o) * inv, b = (hi + 0.51 - o) * inv;
  vec3 near = min(a, b), far = max(a, b);
  float t0 = max(max(near.x, near.y), max(near.z, 0.0));
  float t1 = min(min(far.x, far.y), min(far.z, best));
  if (t0 >= t1) return;
  vec3 cell = clamp(floor(o + d * (t0 + 1e-4) + 0.5), lo, hi);
  vec3 way = sign(d), next = (cell + 0.5 * way - o) * inv;
  for (int i = 0; i < 7; i++) {
    float leave = min(next.x, min(next.y, next.z));
    int s = int(cell.x + 3.0 * cell.y + 9.0 * cell.z) + 13;
    if (s != self && s != 13) {
      // Distance to a convex shape is a convex function along a ray, so Newton's
      // steps from outside never overshoot, and settle in two or three.
      vec3 qo = pieceIn(s, o - cell), qd = pieceIn(s, d), g;
      int kind = int(uPieceX[s].w);
      float t = t0;
      for (int k = 0; k < 6; k++) {
        float e = piece(kind, qo + qd * t, g);
        if (e < 0.001) {
          if (t < best) { best = t; slot = s; at = qo + qd * t; }
          return;
        }
        float v = dot(g, qd);
        if (v > -1e-3) break;
        t -= e / v;
        if (t > leave + 0.02) break;
      }
    }
    t0 = max(leave, t0);
    if (t0 >= t1) return;
    vec3 go = next.x <= leave ? vec3(1, 0, 0) : next.y <= leave ? vec3(0, 1, 0) : vec3(0, 0, 1);
    cell += go * way;
    next += go * abs(inv);
    if (any(lessThan(cell, lo)) || any(greaterThan(cell, hi))) return;
  }
}

int trace(vec3 o, vec3 d, int self, out vec3 at, out float t) {
  int slot = -1;
  t = 100.0;
  at = vec3(0);
  int layers = int(uCount.x);
  for (int l = 0; l < layers; l++) traceLayer(l, o, d, self, t, slot, at);
  float b = dot(o, d), c = dot(o, o) - ${f(CORE_RADIUS ** 2)}, h = b * b - c;
  if (self != 13 && c > 0.0 && b < 0.0 && h > 0.0 && -b - sqrt(h) < t) {
    slot = 13;
    t = -b - sqrt(h);
    at = o + d * t;
  }
  return slot;
}

// How close a ray comes to a convex shape, as distance over how far along it is: below 0
// it goes through. That's the shape's outline as seen from the ray's start, so it says how
// much of a soft-edged cone gets past. The tightest point is where the tangent of the
// distance passes through the start; two tangents close in on it from both sides.
#define APPROACH(DISTANCE) \
  vec3 g; \
  float t0 = 0.004, e = DISTANCE(o + d * t0), v0 = dot(g, d), c0 = e - v0 * t0, least = e / t0; \
  at = t0; \
  if (c0 <= 0.0 || t1 <= t0) return least; \
  e = DISTANCE(o + d * t1); \
  float v1 = dot(g, d), c1 = e - v1 * t1; \
  if (e / t1 < least) { least = e / t1; at = t1; } \
  for (int i = 0; i < 4; i++) { \
    if (least < -wide || v0 >= v1) break; \
    float t = clamp((c1 - c0) / (v0 - v1), t0, t1); \
    e = DISTANCE(o + d * t); \
    float v = dot(g, d), c = e - v * t; \
    if (e / t < least) { least = e / t; at = t; } \
    if (c > 0.0) { c0 = c; v0 = v; } else { c1 = c; v1 = v; } \
  } \
  return least;

float box(vec3 q, vec3 half_, out vec3 g) {
  vec3 a = abs(q) - half_ + R, m = max(a, 0.0);
  float l = length(m);
  if (l > 1e-5) { g = m / l * sign(q); return l - R; }
  g = a.x > max(a.y, a.z) ? vec3(sign(q.x), 0, 0) : a.y > a.z ? vec3(0, sign(q.y), 0) : vec3(0, 0, sign(q.z));
  return max(a.x, max(a.y, a.z)) - R;
}
float approachPiece(int kind, vec3 o, vec3 d, float wide, out float at) {
  float t1 = max(-dot(o, d), 0.0) + 0.9;
  #define TO_PIECE(q) piece(kind, q, g)
  APPROACH(TO_PIECE)
}
// A whole layer at once: from outside, nine pieces side by side are one rounded slab.
float approachLayer(int l, vec3 o, vec3 d, float wide, out float at) {
  vec3 half_ = 0.5 * (uHigh[l].xyz - uLow[l].xyz) + H;
  o = layerIn(l, o) - 0.5 * (uHigh[l].xyz + uLow[l].xyz);
  d = layerIn(l, d);
  float t1 = max(-dot(o, d), 0.0) + 2.3;
  #define TO_BOX(q) box(q, half_, g)
  APPROACH(TO_BOX)
}

float shade(vec3 o, vec3 d, int self, float wide) {
  float left = 1.0, at;
  int own = self < 0 ? -1 : int(uPieceY[self].w), layers = int(uCount.x);
  for (int l = 0; l < layers; l++) {
    if (l != own) left *= clamp(0.5 + 0.5 * approachLayer(l, o, d, wide, at) / wide, 0.0, 1.0);
  }
  if (own < 0 || left <= 0.0) return left;

  // Then its neighbours in the same layer, which matter in the gaps.
  vec3 lo = uLow[own].xyz, hi = uHigh[own].xyz;
  o = layerIn(own, o);
  d = layerIn(own, d);
  d = mix(d, vec3(1e-5), lessThan(abs(d), vec3(1e-5)));
  vec3 inv = 1.0 / d, far = max((lo - 0.52 - o) * inv, (hi + 0.52 - o) * inv);
  float t = 0.0, end = min(far.x, min(far.y, far.z));
  vec3 cell = slotCell(self), way = sign(d), next = (cell + 0.5 * way - o) * inv;
  for (int i = 0; i < 4; i++) {
    t = min(next.x, min(next.y, next.z));
    vec3 go = next.x <= t ? vec3(1, 0, 0) : next.y <= t ? vec3(0, 1, 0) : vec3(0, 0, 1);
    cell += go * way;
    next += go * abs(inv);
    if (t >= end || left <= 0.0 || any(lessThan(cell, lo)) || any(greaterThan(cell, hi))) return left;
    int s = int(cell.x + 3.0 * cell.y + 9.0 * cell.z) + 13;
    if (s != 13) left *= clamp(0.5 + 0.5 * approachPiece(int(uPieceX[s].w), pieceIn(s, o - cell), pieceIn(s, d), wide, at) / wide, 0.0, 1.0);
  }
  return left;
}

float middle(vec3 q) { return max(min(q.x, q.y), min(max(q.x, q.y), q.z)); }

// Which side's colour a point shows, and whether it's coloured shell (1) or the plastic behind it (0).
float shell(int kind, vec3 q, float blur, out int side) {
  float top, depth = 0.30;   // centres
  if (kind == 3) {
    side = q.z > max(q.x, q.y) ? 2 : q.x > q.y ? 0 : 1;
    top = max(q.x, max(q.y, q.z));
    // Deeper towards the inner tips, following the width of the opening beside them.
    depth = min(0.28, 0.05 + ${f(TONGUE.radius)} * pow(clamp((${f(TONGUE.radius - HALF)} - middle(q)) / ${f(TONGUE.radius)}, 0.0, 1.0), ${f(TONGUE.power)}));
  } else if (kind == 2) {
    side = q.z > q.x ? 2 : 0;
    top = max(q.x, q.z);
    depth = abs(q.y) > 0.482 ? 0.05 : 0.42;
  } else {
    side = 2;
    top = q.z;
  }
  // The shell's share of what lies within half a blur of here, going no further out than the piece itself.
  float here = H - top, from = max(here - 0.5 * blur, 0.0), to = max(here, 0.0) + 0.5 * blur;
  return clamp((depth - from) / (to - from), 0.0, 1.0);
}

// The frosted plastic behind the shell. Near a corner's inner tips it takes on the colour of the shell above it.
vec3 insideOf(int slot, vec3 q, vec3 colour) {
  if (uPieceX[slot].w < 2.5) return uInside[slot].rgb;
  float deep = H - max(q.x, max(q.y, q.z));
  return mix(uInside[slot].rgb, colour, 0.85 * smoothstep(0.14, 0.34, -middle(q)) * (1.0 - smoothstep(0.35, 0.75, deep)));
}

vec3 albedo(int slot, vec3 q) {
  if (slot == 13) return uCore.rgb;
  int side;
  float on = shell(int(uPieceX[slot].w), q, 0.02, side);
  vec3 colour = uSide[slot * 3 + side].rgb;
  return mix(insideOf(slot, q, colour), colour, on);
}

// Where a point of a piece is kept in a map whose squares are "size" texels wide, and the start of its square.
vec2 mapAt(int slot, vec3 q, float size, out vec2 corner) {
  vec3 a = abs(q);
  int axis = a.x > max(a.y, a.z) ? 0 : a.y > a.z ? 1 : 2;
  vec3 r = axis == 0 ? q.xyz : axis == 1 ? q.yzx : q.zxy;
  vec2 u = r.yz / abs(r.x), u2 = u * u, u4 = u2 * u2;
  vec2 s = u * (${f(WARP)} + ${f(1 - WARP)} * u4 * u4);
  int tile = slot * 6 + axis * 2 + (r.x < 0.0 ? 1 : 0);
  corner = vec2(tile % ${TILES_ACROSS}, tile / ${TILES_ACROSS}) * size;
  return corner + 0.5 + (clamp(s, -1.0, 1.0) * 0.5 + 0.5) * (size - 1.0);
}
const vec2 SHEET = vec2(${TILES_ACROSS}, ${TILES_DOWN});

// Light arriving from a panel nothing blocks, facing n, as a share of its brightness.
// Fades out as the panel sinks below the surface's own horizon.
float facing(vec3 flux, vec3 n) {
  float l = max(length(flux), 1e-6), up = dot(flux, n) / l, half_ = sqrt(l), over = max(up + half_, 0.0);
  return l * (up > half_ ? up : over * over / (4.0 * half_));
}
vec3 fluxAt(int i, vec3 p) {
  int k = i * 10;
  return uFlux[k].xyz + uFlux[k + 1].xyz * p.x + uFlux[k + 2].xyz * p.y + uFlux[k + 3].xyz * p.z
    + uFlux[k + 4].xyz * p.x * p.x + uFlux[k + 5].xyz * p.y * p.y + uFlux[k + 6].xyz * p.z * p.z
    + uFlux[k + 7].xyz * p.x * p.y + uFlux[k + 8].xyz * p.y * p.z + uFlux[k + 9].xyz * p.z * p.x;
}
`;
