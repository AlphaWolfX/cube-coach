/** The arrow for the next turn: a ribbon that hugs the layer and runs round its edge. */
import { BufferAttribute, BufferGeometry, ShaderMaterial, Vector3, Vector4 } from 'three';
import type { Vec } from '../cube/state';
import type { Band } from './look';

/** How far the ribbon floats from the middle of the cube, and how round it goes over the edge. */
const OUT = 1.525;
const BEND = 0.12;
/** Half the width of the strip it's drawn on. */
const HALF_WIDTH = 0.42;
/** A half turn starts and ends this far from the middle of its sides, so it covers both. */
const HALF_TURN_REACH = 1.12;

interface Step { out: number; along: number }

/** Points on the ribbon's path, measured along the first side and then the second. */
function path(reach: number): { steps: Step[]; at: number[] } {
  const steps: Step[] = [{ out: OUT, along: -reach }];
  const flat = OUT - BEND;
  for (let i = 0; i <= 8; i++) steps.push({ out: OUT, along: -reach + ((flat + reach) * i) / 8 });
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    steps.push({ out: flat + BEND * Math.cos(a), along: flat + BEND * Math.sin(a) });
  }
  for (let i = 1; i <= 8; i++) steps.push({ out: flat - ((flat + reach) * i) / 8, along: OUT });
  let length = 0;
  const at = steps.map((step, i) => {
    if (i) length += Math.hypot(step.out - steps[i - 1].out, step.along - steps[i - 1].along);
    return length;
  });
  return { steps, at };
}

/** The strip for a band, with distances along and across it for the shader to draw the arrow in. */
export function arrowGeometry({ axis, from, to, half }: Band): BufferGeometry {
  const { steps, at } = path(half ? HALF_TURN_REACH : 0);
  const point = ({ out, along }: Step, side: number): Vec =>
    [0, 1, 2].map((k) => from[k] * out + to[k] * along + axis[k] * (1 + side * HALF_WIDTH)) as unknown as Vec;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(steps.flatMap((s) => [...point(s, -1), ...point(s, 1)])), 3));
  geometry.setAttribute('along', new BufferAttribute(new Float32Array(at.flatMap((v) => [v, -HALF_WIDTH, v, HALF_WIDTH])), 2));
  geometry.setIndex(steps.slice(1).flatMap((_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]));
  geometry.userData.length = at.at(-1);
  return geometry;
}

/** What's drawn in the strip, by the place of its style in ARROW_STYLES. `x` runs from the tail to `uLength`. */
export function arrowMaterial(shared: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: 2, premultipliedAlpha: true,
    uniforms: {
      ...shared,
      uLean: { value: new Vector4(0, 0, 0, 1) }, uColour: { value: new Vector3(1, 1, 1) }, uLength: { value: 1 }, uTwo: { value: 0 },
      uStyle: { value: 0 }, uFlow: { value: -1 },
    },
    vertexShader: /* glsl */ `
attribute vec2 along;
uniform vec4 uView;
uniform vec4 uLean;
varying vec2 vAlong;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(turn(uView, turn(uLean, position)), 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColour;
uniform float uLength;
uniform float uTwo;
uniform int uStyle;
/* How far something has run along it, or less than 0 at rest. */
uniform float uFlow;
varying vec2 vAlong;

/* Distance to a rounded triangle with its point at the origin, opening backwards. */
float head(vec2 p, vec2 corner, float bevel) {
  p.y = abs(p.y);
  vec2 edge = corner * clamp(dot(p, corner) / dot(corner, corner), 0.0, 1.0);
  float slant = length(p - edge);
  vec2 q = vec2(corner.x, min(p.y, corner.y));
  float back = length(p - q);
  bool inside = p.x > corner.x && p.y * -corner.x < corner.y * -p.x;
  return (inside ? -1.0 : 1.0) * min(slant, back) - bevel;
}
/* Distance to a line with round ends, bent at the origin and opening backwards. */
float chevron(vec2 p, vec2 arm, float thick) {
  p.y = abs(p.y);
  return length(p - arm * clamp(dot(p, arm) / dot(arm, arm), 0.0, 1.0)) - thick;
}
float line(vec2 p, float from, float to, float thick) { return length(vec2(p.x - clamp(p.x, from, to), p.y)) - thick; }

float soft;
float fill = 0.0;
float shade = 0.0;
/* A shape this visible, with a shadow round it so that it shows on any sticker. */
void ink(float shape, float light) {
  fill = max(fill, clamp(0.5 - shape / soft, 0.0, 1.0) * light);
  shade = max(shade, 0.6 * (1.0 - smoothstep(0.0, 0.11, shape)) * min(1.0, light * 1.4));
}

/* A blunt point at x, with a glow, and a tail that thins out behind it. */
void comet(vec2 p, float x, float light) {
  float behind = (x - 0.3 - p.x) / min(2.2, uLength * 0.6);
  // It can't be longer than the way it has come.
  float glow = pow(1.0 - clamp(behind, 0.0, 1.0), 1.3) * smoothstep(0.0, 0.3, p.x);
  float tail = behind < 0.0 ? 1.0 : abs(p.y) - 0.2 * pow(max(0.0, 1.0 - behind), 0.8);
  float shape = min(tail, head(p - vec2(x, 0.0), vec2(-0.3, 0.17), 0.075));
  ink(shape, glow * light);
  fill = max(fill, 0.36 * exp(-max(shape, 0.0) * 9.0) * glow * glow * light);
}

void main() {
  soft = max(fwidth(vAlong.y), 1e-4);
  vec2 at = vAlong;
  vec2 p = vec2(at.x - uLength + 0.06, at.y);
  bool two = uTwo > 0.5;
  if (uStyle == 0) {
    vec2 corner = vec2(-0.36, 0.25);
    float shape = head(p, corner, 0.035);
    if (two) shape = min(shape, head(p + vec2(0.46, 0.0), corner, 0.035));
    shape = min(shape, max(abs(p.y) - 0.085, p.x - (two ? -0.8 : -0.34)));
    // The tail fades in, so the way it points is clear at a glance.
    ink(shape, smoothstep(0.02, uLength * 0.45, at.x));
  } else if (uStyle == 1) {
    // Two on each side of the edge, clear of the bend. Double ones for a half turn.
    float busy = uFlow < 0.0 ? 0.0 : smoothstep(0.0, 0.14, uFlow) * (1.0 - smoothstep(0.86, 1.0, uFlow));
    float wave = mix(-1.2, 4.2, uFlow);
    for (int i = 0; i < 4; i++) {
      float n = float(i);
      float place = two ? n * 1.24 - 1.68 + (i > 1 ? 0.12 : 0.0) : n * 0.66 - 0.86 + (i > 1 ? 0.12 : 0.0);
      vec2 q = vec2(at.x - uLength * 0.5 - place, at.y);
      float shape = chevron(q, vec2(-0.25, 0.27), 0.07);
      if (two) shape = min(shape, chevron(q + vec2(0.33, 0.0), vec2(-0.25, 0.27), 0.07));
      float pulse = exp(-1.6 * (wave - n) * (wave - n));
      ink(shape, mix(0.64 + 0.12 * n, 0.34 + 0.66 * pulse, busy));
    }
  } else if (uStyle == 2) {
    float end = uLength - 0.16;
    float run = uFlow < 0.0 ? 1.0 : smoothstep(0.0, 1.0, min(1.0, uFlow * 1.1));
    float fresh = uFlow < 0.0 ? 1.0 : smoothstep(0.0, 0.16, uFlow);
    ink(line(at, 0.1, end, 0.012), 0.35);
    for (int i = 0; i < 2; i++) {
      if (i == 1 && !two) break;
      float gap = 0.72 * float(i);
      if (fresh < 1.0) comet(at, end - gap, 1.0 - fresh);
      comet(at, mix(0.15, end, run) - gap, fresh);
    }
  } else if (uStyle == 3) {
    float shape = min(line(at, 0.12, uLength - 0.07, 0.038), length(at - vec2(0.12, 0.0)) - 0.085);
    vec2 arm = vec2(-0.27, 0.25);
    shape = min(shape, chevron(p, arm, 0.042));
    if (two) shape = min(shape, chevron(p + vec2(0.32, 0.0), arm, 0.042));
    ink(shape, 1.0);
  } else {
    vec2 corner = vec2(-0.48, 0.32);
    float first = head(p + vec2(0.05, 0.0), corner, 0.045);
    float shape = min(line(at, 0.28, uLength - (two ? 1.0 : 0.6), 0.15), first);
    // Kept apart by a seam, so that they stay two.
    if (two) shape = min(first, max(min(shape, head(p + vec2(0.55, 0.0), corner, 0.045)), 0.055 - first));
    ink(shape, 1.0);
  }
  float alpha = fill + shade * (1.0 - fill);
  gl_FragColor = vec4(uColour * fill, alpha);
}`,
  });
}
