import { CAP, CORE_RADIUS, CROWN, HALF, TONGUE } from './shape';
import { f } from './trace';

export const VIEW_VERTEX = /* glsl */ `
layout(location = 0) in ivec4 aTile;
uniform sampler2D uMesh;
uniform int uSteps;
centroid out vec3 vWhere;
flat out ivec4 vTile;
void main() {
  int cell = gl_VertexID / 6, k = gl_VertexID % 6;
  ivec2 c = ivec2(cell % uSteps, cell / uSteps);
  ivec2 o = k == 0 || k == 3 ? ivec2(0) : k == 1 ? ivec2(1, 0) : k == 5 ? ivec2(0, 1) : ivec2(1);
  if ((aTile.y & 1) == 1) { o = o.yx; c = c.yx; }
  vWhere = texelFetch(uMesh, c + o + ivec2(aTile.y, aTile.z) * (uSteps + 1), 0).xyz;
  vTile = aTile;
  gl_Position = uClip * vec4(layerOut(aTile.w, pieceOut(aTile.x, vWhere) + slotCell(aTile.x)), 1);
}`;

/** The exact surface under a pixel: crowned faces, oval corners and dimples included. */
const SURFACE = /* glsl */ `
float oval2(vec2 a, float r, float p, out vec2 g) {
  a += r;
  vec2 m = max(a, 0.0);
  if (m.x + m.y > 1e-5) {
    vec2 m1 = pow(m, vec2(p - 1.0));
    float s = dot(m1, m), l = pow(s, 1.0 / p);
    g = m1 * (l / s);
    return l - r;
  }
  g = a.x > a.y ? vec2(1, 0) : vec2(0, 1);
  return max(a.x, a.y) - r;
}

float surface(int kind, vec3 q, bool pitted, out vec3 g) {
  vec3 q2 = q * q;
  if (kind == 0) { float l = length(q); g = q / l; return l - ${f(CORE_RADIUS)}; }
  if (kind == 1) {
    vec2 w, m;
    float side = oval2(abs(q.xy) - ${f(CAP.half)}, ${f(CAP.radius)}, ${f(CAP.power)}, w);
    float d = corner2(vec2(q.z - ${f(CAP.top)} + ${f(CAP.dome)} * (q2.x + q2.y), side), ${f(CAP.round)}, m);
    g = vec3(m.y * w * sign(q.xy) + m.x * ${f(2 * CAP.dome)} * q.xy, m.x);
    vec3 c = vec3(abs(q.xy) - ${f(CAP.dimple)}, q.z - 0.5);
    float far = length(c);
    if (pitted && far < ${f(CAP.dimpleRadius + 0.05)}) {
      vec3 inwards = -c / far * vec3(sign(q.xy), 1);
      vec2 k;
      d = corner2(vec2(d, ${f(CAP.dimpleRadius)} - far), ${f(CAP.dimpleRound)}, k);
      g = k.x * g + k.y * inwards;
    }
    if (-q.z - ${f(CAP.bottom)} > d) { g = vec3(0, 0, -1); return -q.z - ${f(CAP.bottom)}; }
    return d;
  }
  if (kind == 3) {
    vec3 up = q - ${f(HALF)} + ${f(CROWN)} * (q2.yzx + q2.zxy), down = -q - ${f(HALF)};
    vec3 a = max(up, down) + R, m = max(a, 0.0);
    vec3 s = mix(vec3(-1), vec3(1), greaterThan(up, down));
    float l = length(m);
    vec3 w = l > 1e-5 ? m / l : a.x > max(a.y, a.z) ? vec3(1, 0, 0) : a.y > a.z ? vec3(0, 1, 0) : vec3(0, 0, 1);
    vec3 u = w * max(s, 0.0);
    g = w * s + ${f(2 * CROWN)} * q * (u.yzx + u.zxy);
    return (l > 1e-5 ? l : max(a.x, max(a.y, a.z))) - R;
  }
  vec2 w;
  bool viaX = q.x < q.z;
  float t = oval2(vec2(-(viaX ? q.x : q.z) - H, abs(q.y) - H), ${f(TONGUE.radius)}, ${f(TONGUE.power)}, w);
  vec3 tg = vec3(viaX ? -w.x : 0.0, w.y * sign(q.y), viaX ? 0.0 : -w.x);
  vec3 a = vec3(q.x - H + ${f(CROWN)} * (q2.y + q2.z), t, q.z - H + ${f(CROWN)} * (q2.x + q2.y)) + R, m = max(a, 0.0);
  float l = length(m);
  vec3 k = l > 1e-5 ? m / l : a.y > max(a.x, a.z) ? vec3(0, 1, 0) : a.x > a.z ? vec3(1, 0, 0) : vec3(0, 0, 1);
  g = vec3(k.x, 0, k.z) + k.y * tg + ${f(2 * CROWN)} * q * vec3(k.z, k.x + k.z, k.x);
  return (l > 1e-5 ? l : max(a.x, max(a.y, a.z))) - R;
}
`;

/**
 * Everything glossy, which is the part that depends on where you look from.
 * It needs only the Scene block, `uShine` and a way to look up the matt light on
 * a neighbour, so it can be joined to stored light:
 *
 *   reflection(world, n, nx, ny, away, slot, plastic, row, panels, coat, soft)
 *
 * gives what the clear coat (`coat`) and the plastic under it (`soft`) mirror at a
 * point of the piece in `slot`. nx and ny are the normals one pixel across and down,
 * `away` points to the camera, `plastic` is an entry of uPlastic and `row` its row in uShine;
 * `panels` is the share of each panel seen from there (the contact shadow).
 * Before including it, define `vec3 lightOn(int slot, vec3 at)`: the matt light
 * arriving at a point of another piece, in that piece's own axes.
 */
const REFLECTION = /* glsl */ `
uniform sampler2D uShine;
const float BLUR = 3.4, STRIP = 0.12, HAZE = 0.0166;

// How much of a pixel, w wide and centred on x, lies within -1..1.
vec2 within(vec2 x, vec2 w) { return clamp((min(x + 0.5 * w, 1.0) - max(x - 0.5 * w, -1.0)) / w, 0.0, 1.0); }

// The soft patches beyond the cube.
float patches(vec3 d, float blur) {
  vec3 c = max(vec3(dot(d, uPatch[0].xyz), dot(d, uPatch[1].xyz), dot(d, uPatch[2].xyz)), 1e-4);
  // Blurring a patch widens and dims it. Fitted to GGX, within 0.006 of the exact answer.
  vec3 k = vec3(uPatch[0].w, uPatch[1].w, uPatch[2].w), wide = k / (1.0 + k * blur * blur * (5.77 - 10.6 * blur));
  return uPatchPower.w + dot(uPatchPower.xyz * (wide + 1.0) / (k + 1.0), pow(c, wide));
}

// A strip in the coat, blurred by the coat's slight roughness and by the pixel, so a thin line never sparkles.
// dx and dy are how far the reflection swings from one pixel to the next.
float sharpStrip(int i, vec3 p, vec3 d, vec3 dx, vec3 dy) {
  vec3 c = uPanelAt[i].xyz - p, z = normalize(uPanelAt[i].xyz), u = uPanelU[i].xyz, v = uPanelV[i].xyz;
  float down = dot(d, z);
  if (down < 1e-2) return 0.0;
  float k = dot(c, z) / down;
  vec3 onto = d * k - c;
  u /= dot(u, u);
  v /= dot(v, v);
  dx = (dx - d * (dot(dx, z) / down)) * k;
  dy = (dy - d * (dot(dy, z) / down)) * k;
  vec2 size = vec2(length(vec2(dot(dx, u), dot(dy, u))), length(vec2(dot(dx, v), dot(dy, v))));
  vec2 w = within(vec2(dot(onto, u), dot(onto, v)), min(sqrt(size * size * 1.7 + HAZE * HAZE * k * k * vec2(dot(u, u), dot(v, v))), 40.0));
  return w.x * w.y;
}

// A strip in the rougher plastic: bent into the shape of the blur, then solved (linearly transformed cosines).
float softStrip(int i, vec3 p, vec3 n, vec3 v, float row) {
  float nv = clamp(dot(n, v), 0.02, 1.0);
  vec4 t = texture(uShine, vec2(sqrt(1.0 - nv) * (15.0 / 16.0) + 0.5 / 16.0, row));
  // The nudge gives a direction to pick when looking straight down at the surface.
  vec3 x = normalize(v - n * dot(n, v) + 1e-4 * cross(n, vec3(0, 1, 0))), y = cross(n, x);
  mat3 m = mat3(vec3(t.x, 0, t.y), vec3(0, 1, 0), vec3(t.z, 0, t.w)) * transpose(mat3(x, y, n));
  vec3 c = m * (uPanelAt[i].xyz - p), a = m * uPanelU[i].xyz, b = m * uPanelV[i].xyz;
  vec3 q0 = normalize(c - a - b), q1 = normalize(c + a - b), q2 = normalize(c + a + b), q3 = normalize(c - a + b);
  vec3 sum = vec3(0);
  #define SIDE(A, B) { float k = clamp(dot(A, B), -0.9999, 0.9999); sum += cross(A, B) * (acos(k) / sqrt(1.0 - k * k)); }
  SIDE(q0, q1) SIDE(q1, q2) SIDE(q2, q3) SIDE(q3, q0)
  sum *= 0.15915494;
  return facing(dot(sum, c) < 0.0 ? -sum : sum, vec3(0, 0, 1));
}

// How much of a cone around a reflection the cube itself fills, for a wide and a narrow cone,
// and the piece nearest to its middle.
vec2 filled(vec3 o, vec3 d, int self, vec2 wide, out int slot, out vec3 at) {
  vec2 left = vec2(1);
  float nearest = 1e3, t;
  slot = -1;
  int own = int(uPieceY[self].w), layers = int(uCount.x);
  for (int l = 0; l < layers; l++) {
    if (l == own) continue;
    float gap = approachLayer(l, o, d, wide.x, t);
    if (gap >= wide.x) continue;
    left *= smoothstep(-wide, wide, vec2(gap));
    if (gap < nearest) {
      nearest = gap;
      vec3 q = layerIn(l, o + d * t), cell = clamp(floor(q + 0.5), uLow[l].xyz, uHigh[l].xyz);
      slot = int(cell.x + 3.0 * cell.y + 9.0 * cell.z) + 13;
      at = pieceIn(slot, q - cell);
    }
  }
  vec3 lo = uLow[own].xyz, hi = uHigh[own].xyz, p = layerIn(own, o), v = layerIn(own, d);
  v = mix(v, vec3(1e-5), lessThan(abs(v), vec3(1e-5)));
  vec3 inv = 1.0 / v, far = max((lo - 0.52 - p) * inv, (hi + 0.52 - p) * inv);
  float end = min(far.x, min(far.y, far.z));
  vec3 cell = slotCell(self), way = sign(v), next = (cell + 0.5 * way - p) * inv;
  for (int i = 0; i < 3; i++) {
    float reach = min(next.x, min(next.y, next.z));
    vec3 go = next.x <= reach ? vec3(1, 0, 0) : next.y <= reach ? vec3(0, 1, 0) : vec3(0, 0, 1);
    cell += go * way;
    next += go * abs(inv);
    if (reach >= end || left.x <= 0.0 || any(lessThan(cell, lo)) || any(greaterThan(cell, hi))) break;
    int s = int(cell.x + 3.0 * cell.y + 9.0 * cell.z) + 13;
    if (s == 13) continue;
    vec3 q = pieceIn(s, p - cell), w = pieceIn(s, v);
    float gap = approachPiece(int(uPieceX[s].w), q, w, wide.x, t);
    left *= smoothstep(-wide, wide, vec2(gap));
    if (gap < min(nearest, wide.x)) { nearest = gap; slot = s; at = q + w * t; }
  }
  return 1.0 - left;
}

// The colour of a piece's shell, with neighbouring sides run together over a width of blur.
vec3 shellColour(int slot, vec3 q, float blur) {
  int i = slot * 3, kind = int(uPieceX[slot].w);
  if (kind == 1) return uSide[i + 2].rgb;
  if (kind == 2) return mix(uSide[i].rgb, uSide[i + 2].rgb, clamp(0.5 + (q.z - q.x) / blur, 0.0, 1.0));
  vec3 w = clamp(0.5 + (q - max(q.yzx, q.zxy)) / blur, 0.0, 1.0);
  return (w.x * uSide[i].rgb + w.y * uSide[i + 1].rgb + w.z * uSide[i + 2].rgb) / max(w.x + w.y + w.z, 1e-3);
}

// A piece as a blurred reflection shows it.
vec3 blurredAlbedo(int slot, vec3 q, float blur) {
  if (slot == 13) return uCore.rgb;
  int side;
  return mix(vec3(uAir.y), shellColour(slot, q, blur), shell(int(uPieceX[slot].w), q, blur, side));
}

void reflection(vec3 world, vec3 n, vec3 nx, vec3 ny, vec3 away, int slot, vec4 plastic, float row, vec4 panels, out vec3 coat, out vec3 soft) {
  vec3 d = reflect(-away, n), dx = reflect(-away, nx) - d, dy = reflect(-away, ny) - d, at, o = world + n * 2e-3;
  // The cone for the coat is only as wide as the pixel; the one for the plastic follows its blur.
  vec2 wide = vec2(BLUR * plastic.x, clamp(0.5 * sqrt(dot(dx, dx) + dot(dy, dy)), 0.004, 0.3));
  coat = soft = vec3(0);
  int near = -1;
  vec2 cube = slot == 13 ? vec2(1) : filled(o, d, slot, wide, near, at);
  if (cube.x > 0.0) {
    vec3 where;
    float t;
    int hit = trace(o, d, slot, where, t);
    if (hit == 13) cube = vec2(1);
    if (hit < 0) { hit = near; where = at; }
    if (hit >= 0) {
      vec3 light = lightOn(hit, where) * 0.93;
      coat = blurredAlbedo(hit, where, max(0.006, wide.y * min(t, 1.0))) * light * cube.y;
      soft = blurredAlbedo(hit, where, 0.02 + 1.2 * wide.x * min(t, 1.0)) * light * cube.x;
    }
  }
  vec2 open = 1.0 - cube;
  float sharp = 0.0, blurred = patches(d, plastic.x) * open.x;
  if (open.y > 0.0) {
    // Where a rounded edge is only a pixel or two wide, its reflection swings too far
    // across the pixel for one look, so take four, each covering a quarter.
    int looks = dot(dx, dx) + dot(dy, dy) > 0.01 ? 4 : 1;
    for (int k = 0; k < looks; k++) {
      vec3 e = d, ex = dx, ey = dy;
      if (looks == 4) {
        vec3 m = normalize(n + (nx - n) * (float(k & 1) - 0.5) * 0.5 + (ny - n) * (float(k >> 1) - 0.5) * 0.5);
        e = reflect(-away, m);
        ex *= 0.5;
        ey *= 0.5;
      }
      sharp += patches(e, 0.0);
      for (int i = 0; i < 4; i++) if (uPanelU[i].w > 0.5) sharp += uPanelAt[i].w * sharpStrip(i, world, e, ex, ey);
    }
    sharp /= float(looks);
  }
  for (int i = 0; i < 4; i++) {
    if (uPanelU[i].w < 0.5) continue;
    float share = panels[i], light = uPanelAt[i].w * softStrip(i, world, n, away, row);
    if (light > 0.004 && share > 0.0 && share < 1.0) {
      // Partly hidden: what counts is the part of the strip nearest the reflection.
      vec3 low = uPanelAt[i].xyz - uPanelV[i].xyz - world, along = 2.0 * uPanelV[i].xyz;
      float k = dot(d, along), most = clamp((dot(d, low) * k - dot(low, along)) / (dot(along, along) - k * k), 0.0, 1.0);
      share = 1.0 - filled(o, normalize(low + most * along), slot, vec2(STRIP), near, at).x;
    }
    blurred += light * share;
  }
  coat += sharp * open.y;
  soft += blurred;
}
`;

export const VIEW_FRAGMENT = SURFACE + /* glsl */ `
centroid in vec3 vWhere;
flat in ivec4 vTile;
uniform sampler2D uSeen;
uniform sampler2D uBounce;
uniform sampler2D uLight;
uniform sampler2D uMarkMap;
out vec4 oColour;

vec3 lightOn(int slot, vec3 at) {
  vec2 corner;
  return texture(uLight, mapAt(slot, at, float(N), corner) / (SHEET * float(N))).rgb
    + texture(uBounce, mapAt(slot, at, float(M), corner) / (SHEET * float(M))).rgb;
}
` + REFLECTION + /* glsl */ `
// Share of light a clear surface reflects (index 1.5), at any angle.
float mirror(float c) {
  float g = sqrt(1.25 + c * c), a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b);
}

// Four soft reads: evens out the pattern of rays, which repeats every two texels.
vec4 smoothly(sampler2D map, int slot, vec3 q, float size) {
  vec2 corner, at = mapAt(slot, q, size, corner);
  vec4 s = vec4(max(at - 0.5, corner + 0.5), min(at + 0.5, corner + size - 0.5)) / (SHEET * size).xyxy;
  return 0.25 * (texture(map, s.xy) + texture(map, s.zy) + texture(map, s.xw) + texture(map, s.zw));
}

// Khronos PBR Neutral: colours stay true, only highlights roll off.
vec3 tone(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float now = 1.0 - 0.0576 / (peak - 0.52);
  return mix(vec3(now), c * (now / peak), 1.0 / (0.15 * (peak - now) + 1.0));
}

// The honeycomb on a corner's flat inner sides: 1 on its lines in w, and which way they slope in xyz.
vec4 honeycomb(vec3 q, vec3 facing_, float pixel) {
  if (max(facing_.x, max(facing_.y, facing_.z)) < 0.9) return vec4(0);
  vec2 p = (facing_.x > 0.9 ? q.yz : facing_.y > 0.9 ? q.zx : q.xy) * uCells.x, r = vec2(1, 1.7320508), slant = vec2(0.5, 0.8660254);
  vec2 a = mod(p, r) - 0.5 * r, b = mod(p - 0.5 * r, r) - 0.5 * r, c = dot(a, a) < dot(b, b) ? a : b, d = abs(c);
  float edge = 0.5 - max(d.x, dot(d, slant)), wide = max(uCells.y, pixel * uCells.x * 1.5), ridge = 3.0 * wide;
  d = sign(c) * (d.x > dot(d, slant) ? vec2(1, 0) : slant) * (1.0 - smoothstep(0.0, ridge, edge)) * uCells.y / wide;
  return vec4(facing_.x > 0.9 ? vec3(0, d) : facing_.y > 0.9 ? vec3(d.y, 0, d.x) : vec3(d, 0), (1.0 - smoothstep(0.0, wide, edge)) * uCells.y / wide);
}

void main() {
  int slot = vTile.x, kind = vTile.z, layer = vTile.w;
  vec3 cell = slotCell(slot), q = vWhere, g;
  vec3 away = normalize(uEye.xyz - layerOut(layer, pieceOut(slot, q) + cell));
  vec3 look = -pieceIn(slot, layerIn(layer, away));

  // Slide from the coarse mesh onto the exact surface, then into a dimple if there is one.
  for (int i = 0; i < 2; i++) {
    float e = surface(kind, q, false, g), v = dot(g, look);
    q += v < -0.3 ? look * clamp(e / -v, -0.02, 0.02) : -g * e;
  }
  vec3 pit = vec3(abs(q.xy) - ${f(CAP.dimple)}, q.z - 0.5);
  bool dimple = kind == 1 && q.z > 0.4 && dot(pit, pit) < ${f(CAP.dimpleRadius ** 2)};
  if (dimple) {
    // Walk in; unless the near lip is in the way, jump to where the ray leaves the round hollow.
    vec3 into = look * vec3(sign(q.xy), 1);
    float b = dot(pit, into), out_ = sqrt(b * b - dot(pit, pit) + ${f(CAP.dimpleRadius ** 2)}) - b, t = 0.0, e = 1.0;
    for (int i = 0; i < 3 && e > 5e-4; i++) { e = surface(kind, q + look * t, true, g); t += e; }
    q += look * (e > 5e-4 ? out_ : t);
    pit = vec3(abs(q.xy) - ${f(CAP.dimple)}, q.z - 0.5) / ${f(CAP.dimpleRadius)};
  }
  surface(kind, q, true, g);
  g = normalize(g);
  vec3 n = layerOut(layer, pieceOut(slot, g)), world = layerOut(layer, pieceOut(slot, q) + cell);
  float nv = dot(n, away);

  // The normal one pixel across and one down, from the shape itself. The chip's own
  // differences between pixels are wrong along every outline.
  vec3 nx = n, ny = n;
  if (max(abs(g.x), max(abs(g.y), abs(g.z))) < 0.9995) {
    vec3 across = normalize(vec3(away.z, 0, -away.x)), down = cross(away, across), k;
    float step_ = uEye.w, slope = 1.0 / max(nv, 0.15);
    surface(kind, q + step_ * pieceIn(slot, layerIn(layer, across - away * dot(n, across) * slope)), true, k);
    nx = layerOut(layer, pieceOut(slot, normalize(k)));
    surface(kind, q + step_ * pieceIn(slot, layerIn(layer, down - away * dot(n, down) * slope)), true, k);
    ny = layerOut(layer, pieceOut(slot, normalize(k)));
  }
  if (nv < 0.01) { n = normalize(n + away * (0.01 - nv)); nv = 0.01; }

  // What it's made of.
  vec3 base = uCore.rgb;
  float black = 0.0, inside = 1.0;
  if (slot != 13) {
    int side;
    float on = shell(kind, q, min(uEye.w / nv, 0.03), side);
    vec3 colour = shellColour(slot, q, min(uEye.w / nv, 0.02));
    black = uSide[slot * 3].w;
    inside = 1.0 - on;
    // Black pieces are a touch lighter where they curve, so their shape reads.
    float bend = clamp((0.985 - max(abs(g.x), max(abs(g.y), abs(g.z)))) / 0.185, 0.0, 1.0);
    vec3 frosted = insideOf(slot, q, colour);
    if (kind == 3 && on < 1.0) {
      vec4 comb = honeycomb(q, abs(g), uEye.w / nv) * inside * (1.0 - black);
      frosted *= mix(1.0, uCells.z, comb.w);
      n = normalize(n - uCells.w * layerOut(layer, pieceOut(slot, comb.xyz)));
    }
    base = mix(frosted, mix(colour, uRim.rgb, bend * black), on);
    if (uPieceZ[slot].w > 0.5 && q.z > 0.45) {
      vec2 flip = vec2(1, -1);
      base = mix(base, uMark.rgb, textureGrad(uMarkMap, 0.5 + q.xy * flip, dFdx(vWhere.xy) * flip, dFdy(vWhere.xy) * flip).r);
    }
  }
  vec4 plastic = slot == 13 ? uPlastic[3] : mix(mix(uPlastic[0], uPlastic[2], inside), uPlastic[1], black);
  if (slot != 13) plastic.x *= uInside[slot].w;

  // Matt light, from the maps.
  vec4 seen = smoothly(uSeen, slot, q, float(N)), bounced = smoothly(uBounce, slot, q, float(M));
  vec3 matt = bounced.rgb, flux[4];
  for (int i = 0; i < 4; i++) flux[i] = fluxAt(i, world);
  if (dimple) {
    // A dimple shades itself, and passes its own colour around inside.
    float deep = clamp(-pit.z * 6.0, 0.0, 1.0), lit = 0.0;
    vec3 flat_ = layerOut(layer, pieceOut(slot, vec3(0, 0, 1)));
    for (int i = 0; i < 4; i++) {
      lit += seen[i] * uPanelAt[i].w * facing(flux[i], flat_);
      vec3 l = pieceIn(slot, layerIn(layer, normalize(flux[i])));
      l.xy *= sign(q.xy);
      seen[i] *= mix(1.0, smoothstep(-0.45, 0.35, pit.z - 2.0 * dot(pit, l) * l.z), deep);
    }
    matt = mix(matt, (0.55 * matt + 0.25 * base * lit) / (1.0 - 0.45 * base), deep);
  }
  for (int i = 0; i < 4; i++) matt += seen[i] * uPanelAt[i].w * facing(flux[i], n);

  // Light that came in through the coloured sides spreads through the frosted plastic to its hidden walls,
  // coloured most right beside them, but not where the four pieces around a centre meet: that opening falls to dark.
  // Nor in the gaps between pieces, where little can get out (w is the share of open directions).
  float wall = inside * smoothstep(0.12, 0.35, bounced.w) * (kind == 2 ? step(0.482, abs(q.y)) : 1.0 - smoothstep(0.14, 0.34, -middle(q)));
  if (uAir.z > 0.0 && kind > 1 && wall > 0.0 && black < 0.5) {
    for (int i = 0; i < 3; i++) {
      if (kind == 2 && i == 1) continue;
      vec3 outer = clamp(q, -0.4, 0.4);
      outer[i] = H;
      float deep = H - q[i];
      matt += wall * uAir.z * exp2(-1.4 * deep) * mix(vec3(1), uSide[slot * 3 + i].rgb, 0.15 + 0.7 * exp2(-9.0 * deep)) * lightOn(slot, outer);
    }
  }

  // Moulded plastic is never quite flat: the gloss leans a little, differently on each piece.
  vec3 gloss = n;
  if (slot != 13 && uAir.w > 0.0) {
    vec3 own = uInside[slot].w * vec3(300, 511, 733);
    gloss = normalize(n + uAir.w * layerOut(layer, pieceOut(slot, sin(q.yzx * 4.0 + own) + 0.5 * sin(q.zxy * 9.0 + own.yzx))));
    nx += gloss - n;
    ny += gloss - n;
  }
  vec3 coat, soft;
  reflection(world, gloss, nx, ny, away, slot, plastic, black > 0.5 ? 0.5 : inside > 0.5 ? 0.8333 : 0.1667, seen, coat, soft);
  vec3 rim = vec3(abs(q.xy) - ${f(CAP.dimple)}, q.z - 0.5) / ${f(CAP.dimpleRadius)};
  if (kind == 1 && q.z > 0.4 && dot(rim, rim) < 1.3) {
    // A dimple and its lip mirror the dimple itself.
    vec3 d = pieceIn(slot, layerIn(layer, reflect(-away, n)));
    d.xy *= sign(q.xy);
    float own = 1.0 - smoothstep(-0.25, 0.15, rim.z + 2.0 * max(-dot(rim, d), 0.0) * d.z);
    coat = mix(coat, base * matt, own);
    soft = mix(soft, base * matt, own);
  }
  // A pixel on a rounded edge covers many angles; without this, outlines sparkle.
  nx -= gloss;
  ny -= gloss;
  float shine = mirror(min(sqrt(nv * nv + 0.25 * min(dot(nx, nx) + dot(ny, ny), 0.5)), 1.0)), top = shine * plastic.z, under = plastic.y + (1.0 - plastic.y) * (shine - 0.04) / 0.96;
  under *= 1.0 - (0.683 + 0.76 * plastic.x) * pow(1.0 - nv, 4.78 - 11.1 * plastic.x);
  // Linear light, so the chip averages edges the way a camera does.
  oColour = vec4(clamp(tone(coat * top + (1.0 - top) * (soft * under + (1.0 - under) * base * matt)), 0.0, 1.0), 1);
}`;

/**
 * Last, once edges have been averaged. A camera's pixels overlap a little; so do these,
 * which also takes the steps out of slanted outlines.
 */
export const FINISH_VERTEX = `
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0, 1); }`;

export const FINISH_FRAGMENT = /* glsl */ `
uniform sampler2D uPicture;
out vec4 oColour;
const float SPREAD = 0.18;
void main() {
  vec2 size = vec2(textureSize(uPicture, 0)), at = gl_FragCoord.xy;
  vec4 c = 0.25 * (texture(uPicture, (at + vec2(SPREAD, SPREAD)) / size) + texture(uPicture, (at + vec2(-SPREAD, SPREAD)) / size)
    + texture(uPicture, (at + vec2(SPREAD, -SPREAD)) / size) + texture(uPicture, (at - vec2(SPREAD, SPREAD)) / size));
  if (c.a < 0.002) { oColour = vec4(0); return; }
  vec3 colour = c.rgb / c.a;
#ifdef WIDE
  // The same colours, written for a Display P3 screen.
  colour = mat3(0.8225, 0.0332, 0.0171, 0.1774, 0.9669, 0.0724, 0.0, 0.0, 0.9108) * colour;
#endif
  colour = mix(colour * 12.92, 1.055 * pow(max(colour, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour));
  // Half a step of fixed grain, so slow gradients don't show bands.
  colour += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  oColour = vec4(clamp(colour, 0.0, 1.0) * c.a, c.a);
}`;
