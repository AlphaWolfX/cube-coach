/** How the plastic is drawn. One program for all the pieces and the core inside them. */
import { LOGO, PLASTIC, STUDIO, light, vec } from './studio';
import { FACES } from '../cube/state';
import { DISTANCE } from './look';

/** Colours of the plastic behind the coloured shell, the mechanism, and pieces that don't matter now. */
const INNER = '#cfcecd';
const CORE = '#55585c';
const BLACK = '#343435';

export const VERTEX = /* glsl */ `
attribute vec4 gaps;
attribute vec3 open;
attribute float light;
attribute vec3 iAt;
attribute vec4 iTurned;
attribute vec3 iColours;
attribute vec3 iLit;
attribute vec4 iGaps;
attribute vec3 iInfo;
uniform vec4 uView;
uniform float uFocus;
uniform float uSolid;
uniform int uPass;

varying vec3 vPiece;
varying vec3 vPieceNormal;
varying vec3 vCube;
varying vec3 vCubeNormal;
varying vec3 vOpen;
varying float vLight;
varying float vFreed;
flat varying vec3 vColours;
varying vec3 vLit;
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

varying vec3 vPiece;
varying vec3 vPieceNormal;
varying vec3 vCube;
varying vec3 vCubeNormal;
varying vec3 vOpen;
varying float vLight;
varying float vFreed;
flat varying vec3 vColours;
varying vec3 vLit;
flat varying vec2 vInfo;
flat varying vec4 vTurned;
flat varying float vOpening;
flat varying float vSolid;

const int CORNER = 0;
const int EDGE = 1;
const int CENTRE = 2;
const int CORE = 3;
const vec3 PLASTIC[6] = vec3[6](${FACES.map((face) => vec(light(PLASTIC[face]))).join(', ')});

vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${STUDIO}

/* 0 or 1 with a clean edge one pixel wide. */
float above(float v) { return clamp(v / max(fwidth(v), 1e-5) + 0.5, 0.0, 1.0); }

/* A layer of the cube as a box: how much of the light it takes away from a point beside it. */
const vec3 SLAB = vec3(1.4945, 1.4945, 0.4945);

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
  vec3 colour = mix(${vec(light(INNER))}, dark, uFocus * step(0.99, uSolid));
  float shell = 0.0;
  float lit = 1.0;
  float shade = 1.0;
  vec3 dent = vec3(0.0);

  if (uKind == CORNER || uKind == EDGE) {
    float y = uKind == EDGE ? -9.0 : p.y;
    vec3 which = vec3(above(p.x - max(y, p.z)), above(y - max(p.x, p.z)), above(p.z - max(p.x, y)));
    which /= max(which.x + which.y + which.z, 1e-3);
    float top = max(max(p.x, y), p.z);
    // The colour goes deeper where it can be seen, around the centres.
    float depth;
    if (uKind == CORNER) {
      float low = min(min(p.x, p.y), p.z);
      float middle = p.x + p.y + p.z - top - low;
      depth = mix(0.28, 0.05, smoothstep(-0.42, -0.34, middle));
    } else {
      depth = mix(0.30, 0.05, smoothstep(0.474, 0.486, abs(p.y)));
    }
    shell = above(top - 0.4945 + depth);
    vec3 skin = vec3(0.0);
    for (int i = 0; i < 3; i++) if (which[i] > 0.0) skin += which[i] * PLASTIC[int(vColours[i] + 0.5)];
    lit = mix(max(max(vLit.x, vLit.y), vLit.z), dot(which, vLit), shell);
    // The frosted plastic picks up some of the colour next to it.
    colour = mix(colour * mix(vec3(1.0), skin / max(max(skin.r, skin.g), skin.b), 0.35 * exp((top - 0.44) * 7.0)), skin, shell);
    if (uKind == CORNER && shell < 1.0) {
      vec3 a = abs(pieceNormal);
      vec2 q = (a.x > a.y && a.x > a.z ? p.yz : a.y > a.z ? p.xz : p.xy) * 7.0;
      vec2 r = vec2(1.0, 1.7320508);
      vec2 h1 = mod(q, r) - 0.5 * r;
      vec2 h2 = mod(q - 0.5 * r, r) - 0.5 * r;
      vec2 cell = abs(dot(h1, h1) < dot(h2, h2) ? h1 : h2);
      float rim = max(cell.x, dot(cell, vec2(0.5, 0.8660254)));
      shade *= 1.0 + (1.0 - shell) * 0.09 * smoothstep(0.42, 0.47, rim);
    }
  } else if (uKind == CENTRE) {
    shell = above(p.z - 0.4945 + 0.30);
    lit = vLit.z;
    vec3 skin = PLASTIC[int(vColours.z + 0.5)];
    if (p.z > 0.4) {
      if (vInfo.y > 0.5) skin = mix(skin, ${vec(light(LOGO))}, texture2D(uLogo, p.xy + 0.5).r);
      // Four small dimples.
      vec2 from = abs(p.xy) - 0.31;
      float r = length(from) / 0.065;
      if (r < 1.25) {
        float steep = r < 0.85 ? r * 0.55 : 0.4675 * (1.0 - smoothstep(0.85, 1.2, r));
        dent.xy = -sign(p.xy) * from / max(length(from), 1e-4) * steep;
        shade *= mix(0.8, 1.0, smoothstep(0.2, 1.0, r));
      }
    }
    colour = mix(colour, skin, shell);
  } else {
    colour = mix(${vec(light(CORE))}, dark * 0.5, uFocus);
  }
  colour = mix(dark, colour * shade, lit);

  // Moulded plastic is never perfectly flat, and no two pieces sit exactly alike.
  float seed = vInfo.x;
  vec3 bump = 0.0045 * sin(p.yzx * vec3(5.1, 4.3, 5.7) + seed * vec3(7.0, 3.0, 5.0)) + 0.006 * sin(seed * vec3(91.0, 47.0, 73.0));
  vec3 at = turn(uView, vCube);
  vec3 eye = normalize(vec3(0.0, 0.0, ${DISTANCE.toFixed(2)}) - at);
  // Seen from the side, the near rim of a dimple hides most of it.
  dent *= smoothstep(0.1, 0.8, dot(turn(uView, normalize(vCubeNormal)), eye));
  vec3 cubeNormal = normalize(normalize(vCubeNormal) + turn(vTurned, bump + dent));

  // Light left after the neighbouring pieces, as stored with the piece.
  float open = clamp(vLight, 0.0, 1.0);
  vec3 openTo = normalize(mix(vOpen, cubeNormal, clamp(vFreed, 1e-3, 1.0)));
  vec3 normal = turn(uView, cubeNormal);
  if (dot(normal, eye) < 0.02) normal = normalize(normal + eye * (0.02 - dot(normal, eye)));
  vec3 mirror = reflect(-eye, normal);
  openTo = turn(uView, openTo);

  // A turning layer also shades the ones beside it.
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
        lampShade[i] *= 1.0 - vOpening * smoothstep(0.0, 1.1, through(q, ray));
      }
    }
  }

  // The light that gets in comes through a cone around openTo.
  float cone = sqrt(1.0 - open);
  float wide = smoothstep(0.75, 1.0, open);
  float matte = 0.0;
  for (int i = 0; i < LAMPS; i++) {
    Lamp l = lamp(i);
    vec3 to = l.at - at;
    float far2 = dot(to, to);
    to /= sqrt(far2);
    float seen = mix(smoothstep(cone - 0.45, cone + 0.35, dot(openTo, to)), 1.0, wide);
    matte += l.strength / far2 * soften(dot(normal, to), l.soft) * seen * lampShade[i];
  }
  // Light bounces around between the pieces, so gaps stay colourful as they darken.
  vec3 around = mix(vec3(0.3), colour, 0.8) * 0.92;
  vec3 bounced = open / (1.0 - around * (1.0 - open));
  vec3 body = colour * (matte + AMBIENT * bounced + 0.55 * (bounced - open));

  float facing = clamp(dot(normal, eye), 0.0, 1.0);
    float gloss = mix(0.25, 1.0, shell);
  float rough = mix(0.35, 0.01, shell);
  float curved = smoothstep(0.002, 0.04, 1.0 - max(max(abs(pieceNormal.x), abs(pieceNormal.y)), abs(pieceNormal.z)));
  float fresnel = 0.04 + mix(0.5, 0.96, curved) * pow(1.0 - facing, 5.0);
  float seen = mix(smoothstep(cone - 0.3, cone + 0.2, dot(openTo, mirror)), 1.0, wide) * mirrorShade;
  // Black pieces only get a soft, dim sheen.
  float sheen = mix(0.3, 1.0, lit);
  rough = mix(0.45, rough, lit);
  // On a tight curve one pixel mirrors a wide stretch of the studio. Blurring by that much keeps thin highlights steady.
  rough += 0.6 * length(fwidth(mirror));
  float coat = studio(at, mirror, rough, curved) * seen * gloss * sheen;
  float under = studio(at, mirror, 0.3, curved) * seen * 0.3 * sheen;
  vec3 result = body * (1.0 - fresnel * gloss) + fresnel * coat + 0.04 * under;

  gl_FragColor = vec4(result, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Hides steps in dark gradients.
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  if (vSolid < 0.99) {
    // A ghost is a clear shape with visible rims.
    float alpha = vSolid + (1.0 - vSolid) * 0.35 * curved * shell;
    gl_FragColor = vec4((gl_FragColor.rgb + 0.2 * curved * shell) * alpha, alpha);
  }
}
`;
