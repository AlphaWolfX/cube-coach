/** Puts a point of the cube together from its soft light and its reflections. */
import { GLOSS } from './gloss';
import { type Triple } from './matrix';
import { SOFT_LIGHT } from './softlight';
import { STUDIO, linear } from './studio';

const number = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const vector = (v: Triple) => `vec3(${v.map(number).join(', ')})`;
const { shell, inner, black, core } = STUDIO;

/** Texels for each piece in the texture of pieces. */
export const PIECE_TEXELS = 8;

export const CUBE_VERTEX = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${SOFT_LIGHT}
uniform sampler2D pieces;
uniform mat4 toScreen;
uniform vec3 eye;
uniform float modelScale;
uniform float between;
uniform int firstPiece;
layout(location = 0) in vec3 point;
layout(location = 1) in vec3 facing;

out vec3 vOwn;
centroid out vec3 vOwnNormal;
out vec3 vPlace;
centroid out vec3 vNormal;
// The same without keeping it inside the triangle, for how quickly it changes from one pixel to the next.
out vec3 vEven;
centroid out vec3 vLight;
centroid out vec4 vMirror;
centroid out vec3 vClear;
flat out vec4 vColours[3];
flat out vec4 vMark;
flat out int vKind;
flat out int vWays;

void main() {
  int row = firstPiece + gl_InstanceID;
  vec4 a = texelFetch(pieces, ivec2(0, row), 0);
  vec4 b = texelFetch(pieces, ivec2(1, row), 0);
  vec4 c = texelFetch(pieces, ivec2(2, row), 0);
  for (int i = 0; i < 3; i++) vColours[i] = texelFetch(pieces, ivec2(3 + i, row), 0);
  vec4 more = texelFetch(pieces, ivec2(6, row), 0);
  vMark = texelFetch(pieces, ivec2(7, row), 0);
  vKind = int(more.z);
  vWays = int(more.w);
  mat3 turned = mat3(a.xyz, b.xyz, c.xyz);
  vOwn = point * modelScale;
  vOwnNormal = normalize(facing);
  vPlace = turned * vOwn + vec3(a.w, b.w, c.w);
  vNormal = vEven = turned * vOwnNormal;
  vec3 mirrored = reflect(normalize(vPlace - eye), vNormal);
  SoftLight s = softLight(vPlace, vNormal, turned, vOwnNormal, mirrored,
    ivec2(more.xy) + gl_VertexID, ivec2(row * 2, row * 2 + 1), between);
  vLight = s.light;
  vMirror = vec4(s.blocked, s.open);
  vClear = vec3(s.around, s.panels);
  gl_Position = toScreen * vec4(vPlace, 1.0);
}
`;

export const CUBE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${GLOSS}
uniform vec3 eye;
uniform sampler2D mark;
uniform sampler2D sourceGlow;
/** While a layer turns: from the studio to the cube, and to the turning layer as it was before the turn. */
uniform bool turning;
uniform mat3 toCube;
uniform mat3 toLayer;
/** Opposite corners of the still part, then of the layer. */
uniform vec3 blocks[4];
in vec3 vOwn;
centroid in vec3 vOwnNormal;
in vec3 vPlace;
centroid in vec3 vNormal;
in vec3 vEven;
centroid in vec3 vLight;
centroid in vec4 vMirror;
centroid in vec3 vClear;
flat in vec4 vColours[3];
flat in vec4 vMark;
flat in int vKind;
// 1: small flaws, 2: part of the turning layer.
flat in int vWays;
out vec4 colour;

const float H = 0.4945;

/** 0 below the line and 1 above it, softened over one pixel. */
float over(float v) { return clamp(v / max(fwidth(v), 1e-5) + 0.5, 0.0, 1.0); }

/** The sticker's colour and whether it's lit. skin is how much of this is shell rather than inner plastic. The same rule as plastic() in scene.py. */
vec4 sticker(out float skin) {
  vec3 p = vOwn;
  if (vKind == 0) {
    float xy = max(p.x, p.y);
    float top = max(xy, p.z);
    float low = min(min(p.x, p.y), p.z);
    float middle = p.x + p.y + p.z - top - low;
    skin = mix(over(top - H + 0.05), over(top - H + 0.28), over(-0.36 - middle));
    return mix(mix(vColours[1], vColours[0], over(p.x - p.y)), vColours[2], over(p.z - xy));
  }
  if (vKind == 1) {
    skin = mix(over(max(p.x, p.z) - H + 0.30), over(max(p.x, p.z) - H + 0.05), over(abs(p.y) - 0.482));
    return mix(vColours[0], vColours[2], over(p.z - p.x));
  }
  skin = over(p.z - (H - 0.30));
  vec4 c = vColours[2];
  if (vMark != vec4(0.0) && p.z > 0.45) {
    float ink = texture(mark, vec2(dot(p.xy, vMark.xy), -dot(p.xy, vMark.zw)) + 0.5).r;
    c.rgb = mix(c.rgb, ${vector(linear(STUDIO.mark))}, ink);
  }
  return c;
}

/** The fine honeycomb pressed into the flat hidden sides of corners: 1 on a ridge. */
float honeycomb(vec3 p, vec3 facing) {
  vec2 at = (facing.x > 0.98 ? p.yz : facing.y > 0.98 ? p.zx : p.xy) / 0.16;
  const vec2 STEP = vec2(1.0, 1.7320508);
  vec2 a = mod(at, STEP) - STEP * 0.5;
  vec2 b = mod(at - STEP * 0.5, STEP) - STEP * 0.5;
  vec2 c = abs(dot(a, a) < dot(b, b) ? a : b);
  float edge = 0.5 - max(c.x, dot(c, vec2(0.5, 0.8660254)));
  float wide = max(fwidth(at.x) + fwidth(at.y), 0.01);
  return 1.0 - smoothstep(0.03, 0.04 + wide, edge);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 look = normalize(vPlace - eye);
  float slant = clamp(-dot(look, n), 0.0, 1.0);
  vec3 bounce = reflect(look, n);
  vec4 share = shineAt(slant);

  float skin;
  vec4 face = sticker(skin);
  vec3 own = abs(normalize(vOwnNormal));
  float curve = clamp((0.985 - max(max(own.x, own.y), own.z)) / 0.185, 0.0, 1.0);
  float anyLit = max(max(vColours[0].a, vColours[1].a), vColours[2].a);
  vec3 paint = mix(mix(${vector(linear(black.colour))}, ${vector(linear(black.edge))}, curve), face.rgb, face.a);
  vec3 plastic = mix(${vector(linear(black.inner))}, ${vector(linear(inner.colour))}, anyLit);
  float lit = mix(anyLit, face.a, skin);
  if ((vWays & 1) == 1 && vKind == 0 && max(max(own.x, own.y), own.z) > 0.98) plastic *= 1.0 - 0.14 * honeycomb(vOwn, own);
  vec3 base = mix(plastic, paint, skin);
  float coat = mix(${number(black.coat)}, mix(${number(inner.coat)}, ${number(shell.coat)}, skin), lit) * share.x;
  float gloss = mix(share.w, mix(share.z, share.y, skin), lit);
  float rough = mix(${number(black.roughness)}, mix(${number(inner.roughness)}, ${number(shell.roughness)}, skin), lit);
  if (vKind == 3) { base = ${vector(linear(core.colour))}; coat = 0.0; gloss = share.z; rough = ${number(core.roughness)}; }

  float alpha = rough * rough;
  vec2 strip = strips(vPlace, bounce, fwidth(reflect(look, normalize(vEven))), vec2(${number(2 * shell.coatRoughness ** 2)}, 2.0 * alpha), clamp(vClear.yz, 0.0, 1.0));
  vec2 clear = clamp(vec2(vMirror.a, vClear.x), 0.0, 1.0);         // for the sharp reflection and the blurred one
  vec3 hiddenSharp = vMirror.rgb * (1.0 - clear.x);
  vec3 hiddenSoft = vMirror.rgb * (1.0 - clear.y);
  if (turning && vKind != 3) {
    bool moves = (vWays & 2) == 2;
    float outside = smoothstep(1.45, 1.475, dot((moves ? toLayer : toCube) * vPlace, (moves ? toLayer : toCube) * n));
    mat3 other = moves ? toCube : toLayer;
    int first = moves ? 0 : 2;
    int sticker;
    bvec3 side;
    float far;
    // The even normal, so that the change from one pixel to the next is smooth.
    vec3 way = other * reflect(look, normalize(vEven));
    vec2 hit = neighbour(other * vPlace, way, blocks[first], blocks[first + 1], 8.0 * alpha, sticker, side, far);
    vec3 seen = sticker < 0 ? vec3(0.012) : texelFetch(sourceGlow, ivec2(sticker, textureSize(sourceGlow, 0).y - 1), 0).rgb;
    // A hidden side's coloured rim is too thin to matter in the blurred reflection.
    vec3 seenSoft = dot(abs(other * vPlace + way * far), vec3(side)) < 1.4 ? vec3(0.012) : seen;
    // What's mirrored is glossy too.
    vec4 again = shineAt(abs(dot(way, vec3(side))));
    vec3 onwards = way * mix(vec3(1.0), vec3(-1.0), side) * other;
    vec2 light = surroundings(onwards, 0.0) + strips(vPlace + bounce * far, onwards, vec3(0.0), vec2(0.01, 0.24), vec2(1.0));
    float shine2 = again.x * 0.35 * light.x + again.w * light.y;
    hiddenSharp = mix(hiddenSharp, (seen + shine2) * hit.x, outside);
    hiddenSoft = mix(hiddenSoft, (seenSoft + shine2) * hit.y, outside);
    clear = mix(clear, 1.0 - hit, outside);
  }
  vec3 sharp = hiddenSharp + clear.x * (surroundings(bounce, 0.0) + strip.x);
  vec3 soft = hiddenSoft + clear.y * (surroundings(bounce, 2.0 * alpha * alpha * max(slant, 0.1))) + strip.y;
  colour = vec4(coat * sharp + (1.0 - coat) * (gloss * soft + (1.0 - gloss) * base * vLight), 1.0);
}
`;

export const SCREEN_VERTEX = /* glsl */ `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }
`;

/** Khronos PBR Neutral, then the screen's own curve. The same as Blender and three.js at exposure 1. */
export const SCREEN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D picture;
uniform bool wide;
uniform ivec2 corner;
out vec4 colour;

vec3 neutral(vec3 c) {
  const float START = 0.8 - 0.04;
  float x = min(c.r, min(c.g, c.b));
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < START) return c;
  float d = 1.0 - START;
  float now = 1.0 - d * d / (peak + d - START);
  c *= now / peak;
  return mix(c, vec3(now), 1.0 - 1.0 / (0.15 * (peak - now) + 1.0));
}

void main() {
  vec4 c = texelFetch(picture, ivec2(gl_FragCoord.xy) - corner, 0);
  if (c.a <= 0.0) { colour = vec4(0.0); return; }
  vec3 v = neutral(c.rgb / c.a);
  if (wide) v = mat3(0.8224621, 0.0331941, 0.0170827, 0.1775380, 0.9668058, 0.0723974, 0.0, 0.0, 0.9105199) * v;
  v = clamp(v, 0.0, 1.0);
  v = mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v));
  colour = vec4(v * c.a, c.a);
}
`;
