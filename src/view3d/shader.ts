/** How the plastic is drawn. One program for all the pieces and the core inside them. */
import { LOGO, PLASTIC, STUDIO, light, vec } from './studio';
import { FACES } from '../cube/state';
import { DISTANCE } from './look';
import { HALF } from './model/file';

/** Colours of the frosted plastic behind the coloured shell, the mechanism, and pieces that don't matter now. */
const INNER = '#dedad5';
const CORE = '#d6d0c8';
const BLACK = '#1f1f20';
/** For stickers without a colour that still have to be seen as places, in small pictures. */
export const GRAY = '#5c6067';

export const VERTEX = /* glsl */ `
attribute vec4 gaps;
attribute vec3 open;
attribute float light;
attribute vec3 iAt;
attribute vec4 iTurned;
attribute vec3 iColours;
attribute vec3 iLit;
attribute vec4 iGaps;
attribute vec3 iGhost;
attribute vec3 iGhostColours;
attribute vec3 iInfo;
uniform vec4 uView;
uniform float uSolid;
uniform int uPass;

centroid varying vec3 vPiece;
centroid varying vec3 vPieceNormal;
centroid varying vec3 vCube;
centroid varying vec3 vCubeNormal;
centroid varying vec3 vOpen;
centroid varying float vLight;
centroid varying float vFreed;
flat varying vec3 vColours;
varying vec3 vLit;
flat varying vec3 vGhost;
flat varying vec3 vGhostColours;
flat varying vec2 vInfo;
flat varying vec4 vTurned;
flat varying float vOpening;
flat varying float vSolid;

vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

void main() {
  vPiece = position * ${(32767 / 32000).toFixed(6)};
  vPieceNormal = normal;
  vCube = iAt + turn(iTurned, vPiece);
  vCubeNormal = turn(iTurned, normal);
  vOpen = turn(iTurned, open);
  // Light that a neighbouring layer lets in once it has turned away.
  float freed = dot(max(gaps - light, 0.0), iGaps);
  vLight = min(1.0, light + freed);
  vFreed = freed / max(vLight, 0.01);
  // Nothing shades a piece among ghosts.
  vLight = mix(1.0, vLight, smoothstep(0.2, 1.0, uSolid));
  vOpening = max(max(iGaps.x, iGaps.y), max(iGaps.z, iGaps.w));
  vColours = iColours;
  vLit = iLit;
  vGhost = iGhost;
  vGhostColours = iGhostColours;
  vInfo = iInfo.xy;
  vTurned = iTurned;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(turn(uView, vCube), 1.0);
  // Ghosts and solid pieces are drawn in turn. The others are moved out of sight.
  vSolid = mix(uSolid, 1.0, max(max(iLit.x, iLit.y), iLit.z) * iInfo.z);
  bool ghost = vSolid < 0.99;
  if (uPass > 0 && ghost != (uPass == 2)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const FRAGMENT = /* glsl */ `
uniform vec4 uView;
uniform vec3 uAxis;
uniform vec3 uAngles;
uniform int uKind;
uniform float uFocus;
uniform float uSolid;
uniform sampler2D uLogo;

centroid varying vec3 vPiece;
centroid varying vec3 vPieceNormal;
centroid varying vec3 vCube;
centroid varying vec3 vCubeNormal;
centroid varying vec3 vOpen;
centroid varying float vLight;
centroid varying float vFreed;
flat varying vec3 vColours;
varying vec3 vLit;
flat varying vec3 vGhost;
flat varying vec3 vGhostColours;
flat varying vec2 vInfo;
flat varying vec4 vTurned;
flat varying float vOpening;
flat varying float vSolid;

/* How deep the colour goes on corners and edges. */
const float SHELL = 0.038;
const float HALF = ${HALF};
const int CORNER = 0;
const int EDGE = 1;
const int CENTRE = 2;
const int CORE = 3;
const vec3 PLASTIC[6] = vec3[6](${FACES.map((face) => vec(light(PLASTIC[face]))).join(', ')});

vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${STUDIO}

/* 0 or 1 with a clean edge one pixel wide, or a softer one. */
float above(float v, float soft) { return clamp(v / max(fwidth(v), 1e-5 + soft) + 0.5, 0.0, 1.0); }
/* What light turns into after going through plastic of this colour, or off it. */
vec3 hue(int side) { vec3 c = PLASTIC[side]; return c / max(max(c.r, c.g), c.b); }
/* Bright light fades towards white film by film, as in a photo, so that an orange side in the light turns yellower and never pink. */
vec3 film(vec3 c) { return min(c, 0.8) + 0.2 * (1.0 - exp(-5.0 * max(c - 0.8, 0.0))); }

/* A place that a piece goes to, for a point on a side that reaches from -HALF to HALF: the line around it, and what's inside. */
vec2 placeAt(vec2 q, float taken) {
  vec2 d = abs(q) - 0.24;
  float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.12;
  return vec2(1.0 - above(abs(away) - 0.026 - 0.014 * taken, 0.0), 1.0 - above(away, 0.0));
}

/* A layer of the cube as a box: how much of the light it takes away from a point beside it. */
const vec3 SLAB = vec3(${(HALF + 1).toFixed(4)}, ${(HALF + 1).toFixed(4)}, ${HALF.toFixed(4)});

vec3 intoLayer(vec3 p, float layer) {
  vec3 side = uAxis.zxy;
  vec3 other = uAxis.yzx;
  float angle = -uAngles[int(layer) + 1];
  float c = cos(angle), s = sin(angle);
  vec2 q = vec2(dot(p, side), dot(p, other));
  return vec3(c * q.x - s * q.y, s * q.x + c * q.y, dot(p, uAxis));
}

/* One edge of a shape's outline, as its part of the share of the view that the shape fills. */
float outline(vec3 n, vec3 a, vec3 b) {
  vec3 c = cross(a, b);
  float l = length(c);
  return l < 1e-6 ? 0.0 : dot(n, c) / l * acos(clamp(dot(a, b) / (length(a) * length(b)), -1.0, 1.0));
}
/* One side of the box, without the part behind the surface. */
float side(vec3 n, vec3 v[4]) {
  float sum = 0.0;
  vec3 leaves = vec3(0.0), returns = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 a = v[i], b = v[(i + 1) & 3];
    float da = dot(a, n), db = dot(b, n);
    if (da <= 0.0 && db <= 0.0) continue;
    vec3 cut = mix(a, b, da / (da - db + 1e-9));
    if (da <= 0.0) { returns = cut; a = cut; }
    if (db <= 0.0) { leaves = cut; b = cut; }
    sum += outline(n, a, b);
  }
  return abs(sum + outline(n, leaves, returns)) / 6.2832;
}
/* How much of a matte surface's view the box fills. Worked out exactly, so it never flickers. */
float covered(vec3 p, vec3 n) {
  float sum = 0.0;
  for (int k = 0; k < 3; k++) {
    if (abs(p[k]) <= SLAB[k]) continue;
    int i = (k + 1) % 3, j = (k + 2) % 3;
    vec3 v[4];
    for (int c = 0; c < 4; c++) {
      v[c][k] = sign(p[k]) * SLAB[k];
      v[c][i] = c == 0 || c == 3 ? -SLAB[i] : SLAB[i];
      v[c][j] = c < 2 ? -SLAB[j] : SLAB[j];
      v[c] -= p;
    }
    sum += side(n, v);
  }
  return clamp(sum, 0.0, 1.0);
}
/* How far a ray runs through the box. Short runs only graze it, which gives soft-edged shadows. */
float through(vec3 p, vec3 ray) {
  vec3 m = 1.0 / (ray + 1e-6);
  vec3 near = -m * p - abs(m) * SLAB;
  vec3 far = -m * p + abs(m) * SLAB;
  return max(0.0, min(min(far.x, far.y), far.z) - max(max(max(near.x, near.y), near.z), 0.0));
}

void main() {
  vec3 p = vPiece;
  vec3 pieceNormal = normalize(vPieceNormal);
  vec3 dark = ${vec(light(BLACK))};
  vec3 at = turn(uView, vCube);
  vec3 eye = normalize(vec3(0.0, 0.0, ${DISTANCE.toFixed(2)}) - at);
  float open = clamp(vLight, 0.0, 1.0);
  // Closed in between coloured pieces, all light has been off their plastic. A layer that turns away lets in white light.
  float closed = (1.0 - smoothstep(0.3, 0.95, open)) * (1.0 - vFreed);

  vec3 inner = mix(${vec(light(INNER))}, dark, uFocus * step(0.99, uSolid));
  vec3 skin = vec3(0.0);
  // The colour of the light between the pieces here, and how deep inside the cube this is.
  vec3 nearby = vec3(0.0);
  float depth;
  float shell = 0.0;
  float lit = 1.0;
  float shade = 1.0;
  vec3 dent = vec3(0.0);

  if (uKind == CORNER || uKind == EDGE) {
    float y = uKind == EDGE ? -9.0 : p.y;
    vec3 which = vec3(above(p.x - max(y, p.z), 0.0), above(y - max(p.x, p.z), 0.0), above(p.z - max(p.x, y), 0.0));
    which /= max(which.x + which.y + which.z, 1e-3);
    vec3 under = HALF - vec3(p.x, y, p.z);
    depth = min(min(under.x, under.y), under.z);
    // A thin shell of colour over frosted white. It goes deeper at an edge's round end, and the light between
    // the pieces hides where it stops.
    float round = uKind == EDGE ? smoothstep(0.1, 0.6, max(-pieceNormal.x, -pieceNormal.z)) : 0.0;
    shell = above(SHELL + 0.14 * max(closed, round) - depth, 0.1 * closed);
    vec3 weight = exp(-9.0 * under);
    weight /= weight.x + weight.y + weight.z;
    vec3 stain = vec3(1.0);
    for (int i = 0; i < 3; i++) {
      int side = int(vColours[i] + 0.5);
      skin += which[i] * PLASTIC[side];
      nearby += weight[i] * PLASTIC[side];
      // The frosted plastic picks up some of each colour next to it.
      stain *= mix(vec3(1.0), hue(side), 0.4 * exp(-9.0 * under[i]));
    }
    lit = mix(max(max(vLit.x, vLit.y), vLit.z), dot(which, vLit), shell);
    inner *= stain;
    if (uKind == CORNER && shell < 1.0) {
      vec3 a = abs(pieceNormal);
      vec2 q = (a.x > a.y && a.x > a.z ? p.yz : a.y > a.z ? p.xz : p.xy) * 7.0;
      vec2 r = vec2(1.0, 1.7320508);
      vec2 h1 = mod(q, r) - 0.5 * r;
      vec2 h2 = mod(q - 0.5 * r, r) - 0.5 * r;
      vec2 cell = abs(dot(h1, h1) < dot(h2, h2) ? h1 : h2);
      float rim = max(cell.x, dot(cell, vec2(0.5, 0.8660254)));
      shade *= 1.0 + (1.0 - shell) * (1.0 - closed) * 0.09 * smoothstep(0.42, 0.47, rim);
    }
  } else if (uKind == CENTRE) {
    int side = int(vColours.z + 0.5);
    depth = HALF - p.z;
    shell = above(0.3 - depth, 0.08 * closed);
    lit = vLit.z;
    skin = PLASTIC[side];
    nearby = skin;
    if (p.z > 0.4) {
      if (vInfo.y > 0.5) skin = mix(skin, ${vec(light(LOGO))}, texture2D(uLogo, p.xy + 0.5).r);
      // Four small dimples.
      vec2 from = abs(p.xy) - 0.31;
      float r = length(from) / 0.065;
      if (r < 1.25) {
        float steep = r < 0.8 ? r * 0.9 : 0.72 * (1.0 - smoothstep(0.8, 1.15, r));
        dent.xy = -sign(p.xy) * from / max(length(from), 1e-4) * steep;
        // Its near wall lies in the shade of the rim, and the far one catches the light.
        vec3 key = turn(vec4(-vTurned.xyz, vTurned.w), turn(vec4(-uView.xyz, uView.w), lamp(0).at));
        float away = dot(normalize(key.xy), sign(p.xy) * from / max(length(from), 1e-4)) * min(1.5 * r, 1.0);
        shade *= 1.0 - (0.35 + 0.35 * away) * (1.0 - smoothstep(0.45, 1.05, r)) + 0.12 * max(-away, 0.0) * smoothstep(0.6, 0.95, r) * (1.0 - smoothstep(0.95, 1.15, r));
      }
    }
  } else {
    // The mechanism, seen through a side's openings.
    vec3 a = abs(vCube);
    nearby = PLASTIC[a.x > a.y && a.x > a.z ? (vCube.x > 0.0 ? 1 : 4) : a.y > a.z ? (vCube.y > 0.0 ? 0 : 3) : vCube.z > 0.0 ? 2 : 5];
    depth = 0.4;
    inner = mix(${vec(light(CORE))}, dark * 0.5, uFocus);
  }
  vec3 colour = mix(inner * mix(vec3(1.0), nearby, 0.95 * closed), skin, shell);
  float plain = max(-lit, 0.0);
  lit = max(lit, 0.0);
  colour = mix(mix(dark, ${vec(light(GRAY))} * shade, plain), colour * shade, lit);

  // Moulded plastic is never perfectly flat, and no two pieces sit exactly alike.
  float seed = vInfo.x;
  vec3 bump = 0.0045 * sin(p.yzx * vec3(5.1, 4.3, 5.7) + seed * vec3(7.0, 3.0, 5.0)) + 0.006 * sin(seed * vec3(91.0, 47.0, 73.0));
  // Seen from the side, the near rim of a dimple hides most of it.
  dent *= smoothstep(0.1, 0.8, dot(turn(uView, normalize(vCubeNormal)), eye));
  vec3 cubeNormal = normalize(normalize(vCubeNormal) + turn(vTurned, bump + dent));

  // Light left after the neighbouring pieces, as stored with the piece.
  vec3 openTo = normalize(mix(vOpen, cubeNormal, clamp(vFreed, 1e-3, 1.0)));
  vec3 normal = turn(uView, cubeNormal);
  if (dot(normal, eye) < 0.02) normal = normalize(normal + eye * (0.02 - dot(normal, eye)));
  vec3 mirror = reflect(-eye, normal);
  openTo = turn(uView, openTo);

  // A turning layer also shades the ones beside it. Some light goes through it.
  float lampShade[LAMPS];
  for (int i = 0; i < LAMPS; i++) lampShade[i] = 1.0;
  float mirrorShade = 1.0;
  if (vOpening > 0.0) {
    float own = floor(dot(vCube, uAxis) + 0.5);
    vec4 back = vec4(-uView.xyz, uView.w);
    for (float other = -1.0; other < 1.5; other += 1.0) {
      if (abs(other - own) < 0.5 || abs(uAngles[int(other) + 1] - uAngles[int(own) + 1]) < 1e-4) continue;
      vec3 q = intoLayer(vCube, other) - vec3(0.0, 0.0, other);
      vec3 n = intoLayer(normalize(vCubeNormal), other);
      open *= 1.0 - vOpening * covered(q, n);
      mirrorShade *= 1.0 - vOpening * smoothstep(0.0, 0.25, through(q, intoLayer(turn(back, mirror), other)));
      for (int i = 0; i < LAMPS; i++) {
        vec3 ray = intoLayer(turn(back, normalize(lamp(i).at - at)), other);
        lampShade[i] *= 1.0 - 0.8 * vOpening * smoothstep(0.0, 1.1, through(q, ray));
      }
    }
  }

  // The light that gets in comes through a cone around openTo.
  float cone = sqrt(1.0 - open);
  float wide = smoothstep(0.75, 1.0, open);
  float matte = AMBIENT * open;
  for (int i = 0; i < LAMPS; i++) {
    Lamp l = lamp(i);
    vec3 to = l.at - at;
    float far2 = dot(to, to);
    to /= sqrt(far2);
    float seen = mix(smoothstep(cone - 0.45, cone + 0.35, dot(openTo, to)), 1.0, wide);
    matte += l.strength / far2 * soften(dot(normal, to), l.soft) * seen * lampShade[i];
  }
  // Light bounces around between the pieces and soaks through them, so gaps keep their colour and are never black.
  vec3 around = mix(vec3(0.3), colour, 0.8) * 0.92;
  vec3 bounced = open / (1.0 - around * (1.0 - open)) - open;
  vec3 soaked = lit * (1.0 - open) * (0.06 + 1.3 * exp(-13.0 * depth)) * mix(vec3(1.0), nearby * nearby, closed);
  vec3 body = colour * (matte + 0.75 * bounced + soaked);

  float facing = clamp(dot(normal, eye), 0.0, 1.0);
  float gloss = mix(0.25, 1.0, shell);
  float rough = mix(0.35, 0.01, shell);
  float curved = smoothstep(0.002, 0.04, 1.0 - max(max(abs(pieceNormal.x), abs(pieceNormal.y)), abs(pieceNormal.z)));
  float fresnel = 0.04 + 0.4 * pow(1.0 - facing, 5.0);
  float seen = mix(smoothstep(cone - 0.3, cone + 0.2, dot(openTo, mirror)), 1.0, wide) * mirrorShade;
  // Black pieces only get a soft, dim sheen.
  float sheen = mix(0.3, 1.0, lit);
  rough = mix(0.45, rough, lit);
  // On a tight curve one pixel mirrors a wide stretch of the studio. Blurring by that much keeps thin highlights steady.
  rough += 0.6 * length(fwidth(mirror));
  // Where a neighbour hides the studio, the gloss mirrors that neighbour, which looks much like this piece.
  float shine = fresnel * gloss * seen;
  // The far side of a rim mirrors the pale walls. Without them it would end in a thin line of black dots.
  float walls = 0.3 * curved * (1.0 - smoothstep(0.15, 0.45, facing));
  vec3 result = body * (1.0 - shine) + shine * sheen * (studio(at, mirror, rough, curved) + walls);

  // Drawn on whatever is there, as bright from every side.
  float line = 0.0;
  bool isPlace = max(max(vGhost.x, vGhost.y), vGhost.z) > 0.0;
  // Outside the loop, because a graphics card compares neighbouring points for how soft a rim is.
  vec3 taken = smoothstep(0.0, 0.3, vLit);
  mat3x2 places = isPlace ? mat3x2(placeAt(p.yz, taken.x), placeAt(p.xz, taken.y), placeAt(p.xy, taken.z)) : mat3x2(0.0);
  for (int i = 0; i < 3; i++) {
    if (!isPlace || p[i] < HALF - 0.06) continue;
    vec2 place = places[i] * vGhost[i];
    vec3 own = PLASTIC[int(vGhostColours[i] + 0.5)];
    // Softly filled where it's black. Whatever piece in colour is there still shows, so that one only gets the line, a bit wider.
    result = mix(result, own, 0.3 * place.y * (1.0 - taken[i]));
    result = mix(result, own, place.x);
    line = max(line, max(place.x, 0.3 * place.y));
  }

  gl_FragColor = vec4(film(result), 1.0);
  #include <colorspace_fragment>
  // Hides steps in dark gradients.
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  if (vSolid < 0.99) {
    // A ghost is a clear shape with visible rims.
    float alpha = max(line, vSolid + (1.0 - vSolid) * 0.35 * curved * shell);
    gl_FragColor = vec4((gl_FragColor.rgb + 0.2 * curved * shell) * alpha, alpha);
  }
}
`;
