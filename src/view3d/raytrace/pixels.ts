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
 *   reflection(world, n, away, slot, plastic, coat, soft)
 *
 * gives what the clear coat (`coat`) and the plastic under it (`soft`) mirror.
 * Before including it, define `vec3 lightOn(int slot, vec3 at)`: the matt light
 * arriving at a point of another piece, in that piece's own axes.
 */
const REFLECTION = /* glsl */ `
uniform sampler2D uShine;

// How much of a pixel, w wide and centred on x, lies within -1..1.
vec2 within(vec2 x, vec2 w) { return clamp((min(x + 0.5 * w, 1.0) - max(x - 0.5 * w, -1.0)) / w, 0.0, 1.0); }

// The soft patches beyond the cube.
float patches(vec3 d, float blur) {
  vec3 c = max(vec3(dot(d, uPatch[0].xyz), dot(d, uPatch[1].xyz), dot(d, uPatch[2].xyz)), 1e-4);
  // Blurring a patch widens and dims it. Fitted to GGX, within 0.006 of the exact answer.
  vec3 k = vec3(uPatch[0].w, uPatch[1].w, uPatch[2].w), wide = k / (1.0 + k * blur * blur * (5.77 - 10.6 * blur));
  return uPatchPower.w + dot(uPatchPower.xyz * (wide + 1.0) / (k + 1.0), pow(c, wide));
}

// A strip in the sharp coat, filtered to the pixel so a thin line never sparkles.
float sharpStrip(int i, vec3 p, vec3 d) {
  vec3 c = uPanelAt[i].xyz - p, z = normalize(uPanelAt[i].xyz), u = uPanelU[i].xyz, v = uPanelV[i].xyz;
  float k = dot(c, z) / max(dot(d, z), 1e-3);
  vec3 onto = d * k - c;
  vec2 uv = vec2(dot(onto, u) / dot(u, u), dot(onto, v) / dot(v, v));
  vec2 w = within(uv, clamp(abs(dFdx(uv)) + abs(dFdy(uv)), 0.05, 40.0));
  return dot(d, z) > 1e-3 ? w.x * w.y : 0.0;
}

// A strip in the rougher plastic: bent into the shape of the blur, then solved (linearly transformed cosines).
float softStrip(int i, vec3 p, vec3 n, vec3 v, float row) {
  float nv = clamp(dot(n, v), 0.02, 1.0);
  vec4 t = texture(uShine, vec2(sqrt(1.0 - nv) * (15.0 / 16.0) + 0.5 / 16.0, row));
  vec3 x = normalize(v - n * dot(n, v)), y = cross(n, x);
  mat3 m = mat3(vec3(t.x, 0, t.y), vec3(0, 1, 0), vec3(t.z, 0, t.w)) * transpose(mat3(x, y, n));
  vec3 c = m * (uPanelAt[i].xyz - p), a = m * uPanelU[i].xyz, b = m * uPanelV[i].xyz;
  vec3 q0 = normalize(c - a - b), q1 = normalize(c + a - b), q2 = normalize(c + a + b), q3 = normalize(c - a + b);
  vec3 sum = vec3(0);
  #define SIDE(A, B) { float k = clamp(dot(A, B), -0.9999, 0.9999); sum += cross(A, B) * (acos(k) / sqrt(1.0 - k * k)); }
  SIDE(q0, q1) SIDE(q1, q2) SIDE(q2, q3) SIDE(q3, q0)
  sum *= 0.15915494;
  return facing(dot(sum, c) < 0.0 ? -sum : sum, vec3(0, 0, 1));
}

void reflection(vec3 world, vec3 n, vec3 away, int slot, vec4 plastic, float row, out vec3 coat, out vec3 soft) {
  vec3 d = reflect(-away, n), at;
  float t;
  int hit = trace(world + n * 2e-3, d, slot, at, t);
  if (hit >= 0) {
    coat = soft = albedo(hit, at) * lightOn(hit, at) * 0.93;
    return;
  }
  coat = vec3(patches(d, 0.0));
  soft = vec3(patches(d, plastic.x));
  for (int i = 0; i < 4; i++) {
    if (uPanelU[i].w < 0.5) continue;
    coat += uPanelAt[i].w * sharpStrip(i, world, d);
    soft += uPanelAt[i].w * softStrip(i, world, n, away, row);
  }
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
  vec2 corner, uv = mapAt(slot, at, corner) / MAP;
  return texture(uLight, uv).rgb + texture(uBounce, uv).rgb;
}
` + REFLECTION + /* glsl */ `
// Share of light a clear surface reflects (index 1.5), at any angle.
float mirror(float c) {
  float g = sqrt(1.25 + c * c), a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0);
  return 0.5 * a * a * (1.0 + b * b);
}

// Four soft reads: evens out the pattern of rays, which repeats every two texels.
vec4 smoothly(sampler2D map, vec2 at, vec2 corner) {
  vec4 s = vec4(max(at - 0.5, corner + 0.5), min(at + 0.5, corner + float(N) - 0.5)) / MAP.xyxy;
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
    vec3 into = look * vec3(sign(q.xy), 1);
    float b = dot(pit, into);
    q += look * (sqrt(b * b - dot(pit, pit) + ${f(CAP.dimpleRadius ** 2)}) - b);
    q += look * surface(kind, q, true, g);
    pit = vec3(abs(q.xy) - ${f(CAP.dimple)}, q.z - 0.5) / ${f(CAP.dimpleRadius)};
  }
  surface(kind, q, true, g);
  g = normalize(g);
  vec3 n = layerOut(layer, pieceOut(slot, g)), world = layerOut(layer, pieceOut(slot, q) + cell);
  float nv = dot(n, away);
  if (nv < 0.01) { n = normalize(n + away * (0.01 - nv)); nv = 0.01; }

  // What it's made of.
  vec3 base = uCore.rgb;
  float black = 0.0, inside = 1.0;
  if (slot != 13) {
    int side;
    float on = shell(kind, q, min(uEye.w / nv, 0.03), side);
    vec4 face = uSide[slot * 3 + side];
    base = mix(uInside.rgb, face.rgb, on);
    black = uCount.y > 0.5 ? mix(1.0, face.w, on) : 0.0;
    inside = 1.0 - on;
    if (uPieceZ[slot].w > 0.5 && q.z > 0.45) {
      vec2 flip = vec2(1, -1);
      base = mix(base, uMark.rgb, textureGrad(uMarkMap, 0.5 + q.xy * flip, dFdx(vWhere.xy) * flip, dFdy(vWhere.xy) * flip).r);
    }
    float bend = clamp((0.985 - max(abs(g.x), max(abs(g.y), abs(g.z)))) / 0.185, 0.0, 1.0);
    base = mix(base, uRim.rgb, bend * black);
  }
  vec4 plastic = slot == 13 ? uPlastic[3] : mix(mix(uPlastic[0], uPlastic[2], inside), uPlastic[1], black);

  // Matt light, from the maps.
  vec2 corner, at = mapAt(slot, q, corner);
  vec4 seen = smoothly(uSeen, at, corner);
  vec3 matt = smoothly(uBounce, at, corner).rgb, flux[4];
  for (int i = 0; i < 4; i++) flux[i] = fluxAt(i, world);
  if (dimple) {
    // A dimple shades itself, and passes its own colour around inside.
    float deep = clamp(-pit.z * 3.0, 0.0, 1.0), lit = 0.0;
    vec3 flat_ = layerOut(layer, pieceOut(slot, vec3(0, 0, 1)));
    for (int i = 0; i < 4; i++) {
      lit += seen[i] * uPanelAt[i].w * facing(flux[i], flat_);
      vec3 l = pieceIn(slot, layerIn(layer, normalize(flux[i])));
      l.xy *= sign(q.xy);
      seen[i] *= mix(1.0, smoothstep(-0.35, 0.35, pit.z - 2.0 * dot(pit, l) * l.z), deep);
    }
    matt = mix(matt, 0.5 * matt + 0.5 * base * (0.5 * matt + 0.6 * lit), deep);
  }
  for (int i = 0; i < 4; i++) matt += seen[i] * uPanelAt[i].w * facing(flux[i], n);

  vec3 coat, soft;
  reflection(world, n, away, slot, plastic, black > 0.5 ? 0.5 : inside > 0.5 ? 0.8333 : 0.1667, coat, soft);
  // A pixel on a rounded edge covers many angles; without this, outlines sparkle.
  vec3 bend2 = abs(dFdx(n)) + abs(dFdy(n));
  float shine = mirror(min(sqrt(nv * nv + 0.12 * min(dot(bend2, bend2), 1.0)), 1.0)), top = shine * plastic.z, under = plastic.y + (1.0 - plastic.y) * (shine - 0.04) / 0.96;
  under *= 1.0 - (0.683 + 0.76 * plastic.x) * pow(1.0 - nv, 4.78 - 11.1 * plastic.x);
  vec3 colour = tone(coat * top + (1.0 - top) * (soft * under + (1.0 - under) * base * matt));
#ifdef WIDE
  // The same colours, written for a Display P3 screen.
  colour = mat3(0.8225, 0.0332, 0.0171, 0.1774, 0.9669, 0.0724, 0.0, 0.0, 0.9108) * colour;
#endif
  colour = mix(colour * 12.92, 1.055 * pow(max(colour, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, colour));
  oColour = vec4(colour, 1);
}`;
